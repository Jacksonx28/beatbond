// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";

/// @title BondVault — BeatBond's bond vault and callback destination (Base Sepolia).
/// @notice A provider locks ETH behind a service-level promise: ping a
///         heartbeat at least once per window until the period ends, or the
///         bond pays the customer automatically. The payout is triggered by
///         BeatBondReactive on Lasna via the Reactive callback proxy — there
///         is no claim function and no human in the payout path.
///
/// Access control for the callback entry point (`payBreach`) is the
/// reactive-lib-omni guard pattern, verified against the library source
/// (AbstractCallback / AbstractPayer, reactive-lib-omni, read 2026-11-30):
///   - `onlyServiceProvider`: msg.sender must be the callback proxy this
///     contract was constructed with (Base Sepolia proxy below), and
///   - `onlyCallbackSender(rc_)`: the rc_ argument the proxy injects into the
///     payload's first address slot must equal the Reactive contract address
///     this contract was constructed with (`_CALLBACK_SENDER`, immutable).
///
/// Deploy order note (design decision, 2026-11-30): the task brief said the
/// RC address would be "set via a setter after the RC deploys", but the
/// library makes the callback sender IMMUTABLE at construction — a wrong
/// address is unrecoverable. That is safe here precisely because the deploy
/// order is RC first: by the time BondVault is deployed, the RC's address
/// exists and is passed to this constructor. The setter in the system is on
/// the other side: `BeatBondReactive.setCallback(vaultAddress)`, called
/// after BondVault deploys. See README "Deploy order".
contract BondVault is AbstractCallback {
    /// @notice Base Sepolia callback proxy (from PREP.md, confirmed by
    ///         Reactive MCP get_network_info, 2026-11-30).
    address public constant BASE_SEPOLIA_CALLBACK_PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;

    enum BondStatus {
        Active,
        Breached,
        Withdrawn
    }

    struct Bond {
        address provider;
        address beneficiary;
        uint256 amount;
        uint256 windowSeconds;
        uint256 periodEnd;
        BondStatus status;
    }

    /// @notice All bonds, by id (ids start at 1; 0 means "no bond").
    mapping(uint256 bondId => Bond) private _bonds;
    uint256 public bondCount;

    event BondCreated(
        uint256 indexed bondId,
        address indexed provider,
        address indexed beneficiary,
        uint256 amount,
        uint256 windowSeconds,
        uint256 periodEnd
    );

    /// @notice The payout receipt: emitted once, when the Reactive callback
    ///         pays the beneficiary out of a breached bond.
    event PayoutReceipt(uint256 indexed bondId, address indexed beneficiary, uint256 amount, uint256 timestamp);

    event BondWithdrawn(uint256 indexed bondId, address indexed provider, uint256 amount, uint256 timestamp);

    error ZeroBeneficiary();
    error ZeroWindow();
    error ZeroPeriod();
    error BondDoesNotExist(uint256 bondId);
    error BondNotActive(uint256 bondId, BondStatus status);
    error NotProvider(uint256 bondId, address caller);
    error PeriodNotEnded(uint256 bondId, uint256 periodEnd, uint256 now_);
    error PayoutFailed(uint256 bondId, address beneficiary, uint256 amount);

    /// @param reactiveContract_ Address of BeatBondReactive, deployed on
    ///        Lasna BEFORE this contract (deploy step 2 of 4). Immutable in
    ///        the base contract — check it twice before deploying.
    constructor(address reactiveContract_)
        AbstractCallback(IPayable(payable(BASE_SEPOLIA_CALLBACK_PROXY)), reactiveContract_)
    {}

    // ------------------------------------------------------------------
    // Provider actions
    // ------------------------------------------------------------------

    /// @notice Create a bond: lock `msg.value` ETH behind a heartbeat SLA.
    /// @param beneficiary_ The customer, paid automatically on breach.
    /// @param windowSeconds_ Max allowed gap between heartbeats, in seconds.
    /// @param periodSeconds_ How long the SLA runs, in seconds from now.
    /// @return bondId The new bond's id (use it for Heartbeat pings and for
    ///         registering the bond on BeatBondReactive).
    function createBond(address beneficiary_, uint256 windowSeconds_, uint256 periodSeconds_)
        external
        payable
        returns (uint256 bondId)
    {
        if (beneficiary_ == address(0)) revert ZeroBeneficiary();
        if (windowSeconds_ == 0) revert ZeroWindow();
        if (periodSeconds_ == 0) revert ZeroPeriod();

        bondId = ++bondCount;
        uint256 periodEnd = block.timestamp + periodSeconds_;
        _bonds[bondId] = Bond({
            provider: msg.sender,
            beneficiary: beneficiary_,
            amount: msg.value,
            windowSeconds: windowSeconds_,
            periodEnd: periodEnd,
            status: BondStatus.Active
        });

        emit BondCreated(bondId, msg.sender, beneficiary_, msg.value, windowSeconds_, periodEnd);
    }

    /// @notice Take the bond back once the period has ended unbreached.
    ///         Only the provider, only while still Active.
    function withdrawBond(uint256 bondId) external {
        Bond storage bond = _bondOrRevert(bondId);
        if (bond.status != BondStatus.Active) revert BondNotActive(bondId, bond.status);
        if (msg.sender != bond.provider) revert NotProvider(bondId, msg.sender);
        if (block.timestamp < bond.periodEnd) revert PeriodNotEnded(bondId, bond.periodEnd, block.timestamp);

        uint256 amount = bond.amount;
        bond.amount = 0;
        bond.status = BondStatus.Withdrawn;

        (bool success,) = payable(bond.provider).call{ value: amount }("");
        if (!success) revert PayoutFailed(bondId, bond.provider, amount);

        emit BondWithdrawn(bondId, bond.provider, amount, block.timestamp);
    }

    // ------------------------------------------------------------------
    // Reactive callback (the payout)
    // ------------------------------------------------------------------

    /// @notice Breach payout, called by the Reactive callback proxy on behalf
    ///         of BeatBondReactive when a bond's heartbeat went stale.
    /// @dev The first argument is the payload slot the Reactive Network
    ///      replaces with the calling Reactive contract's address; it must be
    ///      present as `address(0)` in the payload the RC builds, and is
    ///      authenticated here by `onlyCallbackSender`. The proxy itself is
    ///      authenticated by `onlyServiceProvider` (msg.sender check in
    ///      AbstractPayer). Idempotent by status: a duplicate callback for an
    ///      already-breached bond reverts inside the proxy-delivered call —
    ///      acceptable here because the RC marks the bond triggered before
    ///      requesting, so duplicates should not occur; a reverting duplicate
    ///      pays nothing twice, which is the safe failure direction.
    ///      TODO-VERIFY: confirm on the first live loop that a duplicate /
    ///      late callback cannot arrive after withdrawBond (period-end race:
    ///      RC stops checking at periodEnd, vault allows withdrawal at
    ///      periodEnd — if a breach callback was already in flight across
    ///      the boundary, whichever lands first wins; both outcomes are
    ///      defensible, but verify the behaviour matches this note).
    function payBreach(address rc_, uint256 bondId) external onlyServiceProvider onlyCallbackSender(rc_) {
        Bond storage bond = _bondOrRevert(bondId);
        if (bond.status != BondStatus.Active) revert BondNotActive(bondId, bond.status);

        uint256 amount = bond.amount;
        address beneficiary = bond.beneficiary;
        bond.amount = 0;
        bond.status = BondStatus.Breached;

        (bool success,) = payable(beneficiary).call{ value: amount }("");
        if (!success) revert PayoutFailed(bondId, beneficiary, amount);

        emit PayoutReceipt(bondId, beneficiary, amount, block.timestamp);
    }

    // ------------------------------------------------------------------
    // Views (what the app page reads)
    // ------------------------------------------------------------------

    function getBond(uint256 bondId)
        external
        view
        returns (
            address provider,
            address beneficiary,
            uint256 amount,
            uint256 windowSeconds,
            uint256 periodEnd,
            BondStatus status
        )
    {
        Bond storage bond = _bondOrRevert(bondId);
        return (bond.provider, bond.beneficiary, bond.amount, bond.windowSeconds, bond.periodEnd, bond.status);
    }

    function bondStatus(uint256 bondId) external view returns (BondStatus) {
        return _bondOrRevert(bondId).status;
    }

    function bondProvider(uint256 bondId) external view returns (address) {
        return _bondOrRevert(bondId).provider;
    }

    function bondBeneficiary(uint256 bondId) external view returns (address) {
        return _bondOrRevert(bondId).beneficiary;
    }

    function bondAmount(uint256 bondId) external view returns (uint256) {
        return _bondOrRevert(bondId).amount;
    }

    function bondWindow(uint256 bondId) external view returns (uint256) {
        return _bondOrRevert(bondId).windowSeconds;
    }

    function bondPeriodEnd(uint256 bondId) external view returns (uint256) {
        return _bondOrRevert(bondId).periodEnd;
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _bondOrRevert(uint256 bondId) internal view returns (Bond storage bond) {
        if (bondId == 0 || bondId > bondCount) revert BondDoesNotExist(bondId);
        bond = _bonds[bondId];
    }

    // Funding for callback gas: AbstractPayer already implements
    // `receive() external payable`, so ETH can be sent to this contract
    // directly to cover callback-proxy debt. No override needed.
}
