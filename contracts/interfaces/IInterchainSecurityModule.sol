// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title IInterchainSecurityModule
 * @notice Interface for Hyperlane Interchain Security Module
 */
interface IInterchainSecurityModule {
    function verify(
        bytes32 _metadata,
        bytes calldata _message,
        bytes calldata _proof
    ) external returns (bool);
}
