// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";

/// @title BeatBondReactive — the Reactive contract (Reactive Lasna, 5318007).
/// @notice Watches heartbeats on Base Sepolia and a Lasna cron timer. When a
///         registered bond's heartbeat goes stale past its window, it asks
///         the Reactive Network to call `BondVault.payBreach` on Base Sepolia,
///         which pays the bond's customer automatically.
///
/// Follows the Omni skeleton in PREP.md exactly (reactive-lib-omni patterns,
/// verified against the library source read 2026-11-30):
///   - `SYSTEM.subscribe(...)` in the constructor, unused topics are
///     REACTIVE_IGNORE (never zero),
///   - `react(LogRecord calldata) external onlySystem`,
///   - callbacks via `SYSTEM.requestCallbackV_1_0(...)`, with `address(0)` as
///     the payload's first argument — the network replaces it with this
///     contract's address, which BondVault authenticates.
///
/// react() NEVER reverts: a reverted reaction is still charged, so every
/// non-actionable log returns early.
///
/// Bond registry (design decision): the RC cannot read BondVault's storage
/// across chains, so bonds are registered here explicitly by the owner
/// (`registerBond`) after the provider creates them in BondVault — bond id,
/// heartbeat window, and period end are mirrored. This is demo-scale by
/// design: at most MAX_BONDS bonds are tracked, and each Cron10 tick loops
/// over all of them once. A production version would subscribe to
/// BondVault's BondCreated event instead of using an owner registry;
/// TODO-VERIFY: evaluate switching registration to a BondCreated
/// subscription before mainnet thinking — it removes the manual step, but
/// the owner registry is the simpler correct thing for the demo and the
/// Dec 1–4 window.
contract BeatBondReactive is AbstractReactive {
    // ------------------------------------------------------------------
    // Constants (PREP.md, checked 2026-11-30)
    // ------------------------------------------------------------------

    uint256 internal constant BASE_SEPOLIA_CHAIN_ID = 84532;

    /// @notice topic0 of Heartbeat.Heartbeat(uint256,address,uint256).
    ///         Computed from the signature so it cannot drift from the event.
    uint256 internal constant HEARTBEAT_TOPIC0 = uint256(keccak256("Heartbeat(uint256,address,uint256)"));

    /// @notice Legacy system contract on Lasna that emits Cron events.
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;

    /// @notice Cron10: a tick every ~10 seconds. With the demo's 120-second
    ///         heartbeat window, a breach is caught within ~10s of expiry.
    ///         Cron ticks bill whether react() acts or not — pause outside
    ///         demo runs (see pause()/resume()).
    uint256 internal constant CRON10_TOPIC0 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;

    uint64 internal constant CALLBACK_GAS_LIMIT = 1000000;

    /// @notice Hard bound on tracked bonds (demo scale; see header note).
    uint256 public constant MAX_BONDS = 32;

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    struct TrackedBond {
        uint256 windowSeconds;
        uint256 periodEnd;
        uint256 lastBeat;
        bool active;
        bool triggered;
    }

    address public owner;

    /// @notice The Heartbeat contract on Base Sepolia this RC watches.
    ///         Passed to the constructor — Heartbeat has no dependency on
    ///         this contract, so it is deployed before the RC (see README).
    address public immutable heartbeatContract;

    /// @notice BondVault on Base Sepolia. Set after BondVault deploys
    ///         (it needs this contract's address first — deploy order:
    ///         Heartbeat → this RC → BondVault → setCallback → fund).
    address private _callback;

    mapping(uint256 bondId => TrackedBond) public bonds;
    uint256[] private _bondIds;

    bool public paused;

    event BondRegistered(uint256 indexed bondId, uint256 windowSeconds, uint256 periodEnd);
    event BreachTriggered(uint256 indexed bondId, uint256 lastBeat, uint256 windowSeconds, uint256 timestamp);
    event CallbackSet(address indexed callback);
    event Paused();
    event Resumed();

    error NotOwner(address caller);
    error TooManyBonds(uint256 max);
    error BondAlreadyRegistered(uint256 bondId);
    error ZeroWindow();
    error PeriodEndInPast(uint256 periodEnd, uint256 now_);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        _;
    }

    // ------------------------------------------------------------------
    // Construction / setup
    // ------------------------------------------------------------------

    /// @param heartbeat_ The Heartbeat contract address on Base Sepolia.
    constructor(address heartbeat_) payable {
        owner = msg.sender;
        heartbeatContract = heartbeat_;
        _subscribe();
    }

    function _subscribe() internal {
        // (a) Heartbeats from Base Sepolia.
        SYSTEM.subscribe(
            BASE_SEPOLIA_CHAIN_ID, heartbeatContract, HEARTBEAT_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE
        );
        // (b) Cron10 ticks on Lasna itself.
        SYSTEM.subscribe(block.chainid, CRON_EMITTER, CRON10_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _unsubscribe() internal {
        // Identical six arguments to _subscribe — the docs warn that an
        // unsubscribe with different arguments silently does nothing.
        SYSTEM.unsubscribe(
            BASE_SEPOLIA_CHAIN_ID, heartbeatContract, HEARTBEAT_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE
        );
        SYSTEM.unsubscribe(block.chainid, CRON_EMITTER, CRON10_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @notice Point breach callbacks at BondVault. Owner only; called once
    ///         BondVault is deployed (deploy step 4 of 5).
    function setCallback(address callback_) external onlyOwner {
        _callback = callback_;
        emit CallbackSet(callback_);
    }

    function callback() external view returns (address) {
        return _callback;
    }

    // ------------------------------------------------------------------
    // Bond registry
    // ------------------------------------------------------------------

    /// @notice Mirror a BondVault bond here so cron ticks can judge it.
    ///         `lastBeat` starts at registration time, so the provider gets
    ///         one full window from registration to land the first ping.
    function registerBond(uint256 bondId, uint256 windowSeconds_, uint256 periodEnd_) external onlyOwner {
        if (windowSeconds_ == 0) revert ZeroWindow();
        if (periodEnd_ <= block.timestamp) revert PeriodEndInPast(periodEnd_, block.timestamp);
        if (bonds[bondId].windowSeconds != 0) revert BondAlreadyRegistered(bondId);
        if (_bondIds.length >= MAX_BONDS) revert TooManyBonds(MAX_BONDS);

        bonds[bondId] = TrackedBond({
            windowSeconds: windowSeconds_,
            periodEnd: periodEnd_,
            lastBeat: block.timestamp,
            active: true,
            triggered: false
        });
        _bondIds.push(bondId);

        emit BondRegistered(bondId, windowSeconds_, periodEnd_);
    }

    function trackedBondCount() external view returns (uint256) {
        return _bondIds.length;
    }

    // ------------------------------------------------------------------
    // Pause / resume (cron bills per tick — pause outside demo runs)
    // ------------------------------------------------------------------

    /// @notice Unsubscribe from both event sources. Owner only.
    ///         Uses SYSTEM.unsubscribe with the exact subscription arguments,
    ///         per the verified ISubscriptionService API in PREP.md.
    function pause() external onlyOwner {
        if (paused) return;
        paused = true;
        _unsubscribe();
        emit Paused();
    }

    /// @notice Re-subscribe to both event sources. Owner only.
    function resume() external onlyOwner {
        if (!paused) return;
        paused = false;
        _subscribe();
        emit Resumed();
    }

    // ------------------------------------------------------------------
    // The reaction
    // ------------------------------------------------------------------

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        if (paused) return;

        if (log_.topic0 == HEARTBEAT_TOPIC0) {
            _onHeartbeat(log_);
            return;
        }

        if (log_.topic0 == CRON10_TOPIC0) {
            _onCronTick();
            return;
        }

        // Anything else: not actionable, return without reverting.
    }

    function _onHeartbeat(LogRecord calldata log_) internal {
        if (log_.chainId != BASE_SEPOLIA_CHAIN_ID) return;
        if (log_.contractAddress != heartbeatContract) return;

        uint256 bondId = log_.topic1;
        TrackedBond storage bond = bonds[bondId];
        if (!bond.active || bond.triggered) return;

        // The event's non-indexed timestamp is the log data; fall back to
        // the local clock if the data is unexpectedly short.
        uint256 beatTimestamp = block.timestamp;
        if (log_.data.length >= 32) {
            beatTimestamp = abi.decode(log_.data, (uint256));
        }
        if (beatTimestamp > bond.lastBeat) {
            bond.lastBeat = beatTimestamp;
        }
    }

    function _onCronTick() internal {
        address callbackTarget = _callback;
        uint256 count = _bondIds.length;

        for (uint256 i = 0; i < count; i++) {
            uint256 bondId = _bondIds[i];
            TrackedBond storage bond = bonds[bondId];
            if (!bond.active || bond.triggered) continue;

            // Period over: stop tracking. BondVault lets the provider
            // withdraw from here on; no breach can fire after period end.
            if (block.timestamp >= bond.periodEnd) {
                bond.active = false;
                continue;
            }

            if (block.timestamp > bond.lastBeat + bond.windowSeconds) {
                // Mark BEFORE requesting so the callback fires exactly once,
                // even if later ticks arrive while it is in flight.
                bond.triggered = true;
                emit BreachTriggered(bondId, bond.lastBeat, bond.windowSeconds, block.timestamp);

                if (callbackTarget == address(0)) continue; // cannot pay out yet; stays triggered — see README known limit

                bytes memory payload = abi.encodeWithSignature("payBreach(address,uint256)", address(0), bondId);
                SYSTEM.requestCallbackV_1_0(
                    ISystemContract.CallbackConfiguration_V_1_0({
                        chainId: BASE_SEPOLIA_CHAIN_ID,
                        recipient: callbackTarget,
                        gasLimit: CALLBACK_GAS_LIMIT,
                        payload: payload
                    })
                );
            }
        }
    }

    // Funding: AbstractPayer implements `receive() external payable`, and
    // this contract is deployed payable, so it can be funded with lREACT at
    // deployment and topped up by a plain transfer.
}
