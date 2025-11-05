require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 1, // Mainnet chainId
      // Avoid EIP-1559 base fee issues in local tests
      initialBaseFeePerGas: 0,
      forking: {
        url: process.env.MAINNET_RPC_URL || "https://eth-mainnet.g.alchemy.com/v2/zvrP6WKcP4hlYpJym1icCJ01OViMjFqQ",
        enabled: true,
        // Fork from latest block (blockNumber removed to avoid pruned state)
        // blockNumber: 18422582, // Uncomment to fork from specific block if RPC supports it
      },
    },
    arbitrum: {
      url: process.env.ARBITRUM_RPC_URL || "https://arb-mainnet.g.alchemy.com/v2/zvrP6WKcP4hlYpJym1icCJ01OViMjFqQ",
      chainId: 42161,
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};

