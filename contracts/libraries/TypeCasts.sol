// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title TypeCasts
 * @notice Utility library for type conversions
 * @dev Based on Hyperlane documentation
 */
library TypeCasts {
    /**
     * @notice Converts an address to bytes32 (left-padded)
     * @param _address The address to convert
     * @return The bytes32 representation
     */
    function addressToBytes32(address _address) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(_address)));
    }

    /**
     * @notice Converts bytes32 to address (right-truncated)
     * @param _bytes32 The bytes32 to convert
     * @return The address representation
     */
    function bytes32ToAddress(bytes32 _bytes32) internal pure returns (address) {
        return address(uint160(uint256(_bytes32)));
    }
}

// Extension for address type
library AddressTypeCasts {
    using TypeCasts for bytes32;

    function bytes32ToAddress(bytes32 _bytes32) internal pure returns (address) {
        return TypeCasts.bytes32ToAddress(_bytes32);
    }
}


