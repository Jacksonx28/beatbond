// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.29;

/// @title Heartbeat — the origin contract BeatBond watches (Base Sepolia).
/// @notice Minimal heartbeat emitter. A service proves it is alive by calling
///         `ping()` for its bond; each ping emits the `Heartbeat` event that
///         BeatBondReactive subscribes to on Lasna.
///
/// Design choice (documented per design v1): the pinger is recorded per bond
/// inside this contract. The first address to call `registerPinger(bondId)`
/// becomes that bond's provider/pinger, and only that address may ping for
/// the bond afterwards. This keeps `ping()` itself permissionless to deploy
/// and demo (no BondVault cross-reference needed — the two contracts are
/// deliberately decoupled; the bondId namespace is shared by convention and
/// the demo uses the BondVault's bond ids), at the cost of first-come
/// registration. For a production version, registration would be restricted
/// to the BondVault or the bond's provider recorded at bond creation.
contract Heartbeat {
    /// @notice Emitted on every ping. BeatBondReactive subscribes to this
    ///         event's topic0 on Base Sepolia (chainId 84532):
    ///         keccak256("Heartbeat(uint256,address,uint256)").
    /// @param bondId The BondVault bond this heartbeat belongs to (topic1).
    /// @param provider The registered pinger for the bond (topic2).
    /// @param timestamp Block timestamp of the ping (in the log data; the
    ///        Reactive contract reads this, not block numbers — Base Sepolia
    ///        blocks arrive every ~200ms, so timestamps are the only sane
    ///        clock).
    event Heartbeat(uint256 indexed bondId, address indexed provider, uint256 timestamp);

    event PingerRegistered(uint256 indexed bondId, address indexed provider);

    error PingerAlreadyRegistered(uint256 bondId, address provider);
    error NotPinger(uint256 bondId, address caller, address provider);

    /// @notice The registered pinger per bond id (zero = unregistered).
    mapping(uint256 bondId => address provider) public providerOf;

    /// @notice Claim the pinger slot for a bond. First caller wins.
    function registerPinger(uint256 bondId) external {
        address existing = providerOf[bondId];
        if (existing != address(0)) {
            revert PingerAlreadyRegistered(bondId, existing);
        }
        providerOf[bondId] = msg.sender;
        emit PingerRegistered(bondId, msg.sender);
    }

    /// @notice Emit a heartbeat for a bond. Only the registered pinger.
    function ping(uint256 bondId) external {
        address provider = providerOf[bondId];
        if (msg.sender != provider) {
            revert NotPinger(bondId, msg.sender, provider);
        }
        emit Heartbeat(bondId, msg.sender, block.timestamp);
    }
}
