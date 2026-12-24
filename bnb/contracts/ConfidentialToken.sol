// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ZamaBscConfig} from "./ZamaBscConfig.sol";

/**
 * @title ConfidentialToken
 * @notice ERC-7984 confidential fungible token on BNB Smart Chain Testnet (e.g., cUSDT / cBNB).
 *         Includes a permissionless testnet faucet mint so judges and demo users can mint
 *         encrypted balances on BSC Testnet without external faucets.
 */
contract ConfidentialToken is ZamaBscConfig, ERC7984 {
    uint64 public constant MAX_FAUCET_MINT = 1_000_000 * 1e6; // 1,000,000 tokens (6 decimals)

    error FaucetAmountTooLarge();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory contractURI_
    ) ERC7984(name_, symbol_, contractURI_) {}

    /**
     * @notice Testnet faucet: mints an encrypted balance of `clearAmount` (6 decimals) to `to`.
     */
    function faucetMint(address to, uint64 clearAmount) external returns (euint64) {
        if (clearAmount > MAX_FAUCET_MINT) revert FaucetAmountTooLarge();
        euint64 encryptedAmount = FHE.asEuint64(clearAmount);
        return _mint(to, encryptedAmount);
    }
}
