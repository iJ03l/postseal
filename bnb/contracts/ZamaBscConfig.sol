// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/**
 * @title ZamaBscConfig
 * @notice Configures Zama fhEVM coprocessor addresses for BNB Smart Chain Testnet (chainId 97)
 *         using the official Zama Protocol Registry (`zama-ai/protocol-registry` testnet.json),
 *         while also supporting local Hardhat/Anvil (chainId 31337) and Zama's other networks.
 */
abstract contract ZamaBscConfig {
    uint256 internal constant BSC_TESTNET_CHAIN_ID = 97;

    constructor() {
        if (block.chainid == BSC_TESTNET_CHAIN_ID) {
            FHE.setCoprocessor(
                CoprocessorConfig({
                    // Official Zama Protocol Registry (bsc_testnet)
                    ACLAddress: 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36,
                    CoprocessorAddress: 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08,
                    KMSVerifierAddress: 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB
                })
            );
        } else {
            FHE.setCoprocessor(ZamaConfig.getEthereumCoprocessorConfig());
        }
    }

    function confidentialProtocolId() public view returns (uint256) {
        if (block.chainid == BSC_TESTNET_CHAIN_ID) {
            return 10001; // Zama Testnet protocol ID
        }
        return ZamaConfig.getConfidentialProtocolId();
    }
}
