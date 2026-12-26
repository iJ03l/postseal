const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

const ZAMA_BSC_TESTNET = {
  chainId: 97,
  explorer: "https://testnet.bscscan.com",
  ACLAddress: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
  CoprocessorAddress: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
  KMSVerifierAddress: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
  InputVerifierAddress: "0xDd378841F0125656b97818d9d371e1027Df4c424",
  OfficialCUSDCMock: "0xbD875FBC6048461f703691793049Da082CeF9e78",
  WrapperRegistry: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
};

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const networkName = hre.network.name;

  console.log(`\n=== Deploying Postseal Sealed Intents ===`);
  console.log(`Network:  ${networkName} (chainId=${chainId})`);
  console.log(`Deployer: ${deployer.address}`);
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Balance:  ${ethers.formatEther(balance)} native\n`);

  const Token = await ethers.getContractFactory("ConfidentialToken");
  const cUSDT = await Token.deploy("Confidential USDT", "cUSDT", "");
  const r1 = await cUSDT.deploymentTransaction().wait();
  const cUSDTAddr = await cUSDT.getAddress();
  console.log(`cUSDT (ERC-7984):        ${cUSDTAddr} (gas=${r1.gasUsed})`);

  const cBNB = await Token.deploy("Confidential BNB", "cBNB", "");
  const r2 = await cBNB.deploymentTransaction().wait();
  const cBNBAddr = await cBNB.getAddress();
  console.log(`cBNB  (ERC-7984):        ${cBNBAddr} (gas=${r2.gasUsed})`);

  const Verifier = await ethers.getContractFactory("Groth16ClaimVerifier");
  const verifier = await Verifier.deploy(
    { X: 0, Y: 0 },
    { X: [0, 0], Y: [0, 0] },
    { X: [0, 0], Y: [0, 0] },
    { X: [0, 0], Y: [0, 0] },
    []
  );
  const r3 = await verifier.deploymentTransaction().wait();
  const verifierAddr = await verifier.getAddress();
  console.log(`Groth16ClaimVerifier:    ${verifierAddr} (gas=${r3.gasUsed})`);

  const SealedIntents = await ethers.getContractFactory("PostsealSealedIntents");
  const sealedIntents = await SealedIntents.deploy(verifierAddr);
  const r4 = await sealedIntents.deploymentTransaction().wait();
  const sealedIntentsAddr = await sealedIntents.getAddress();
  console.log(`PostsealSealedIntents:   ${sealedIntentsAddr} (gas=${r4.gasUsed})`);
  console.log(`Total deployment gas:    ${r1.gasUsed + r2.gasUsed + r3.gasUsed + r4.gasUsed}`);

  const deployment = {
    network: networkName,
    chainId,
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    contracts: {
      cUSDT: cUSDTAddr,
      cBNB: cBNBAddr,
      Groth16ClaimVerifier: verifierAddr,
      PostsealSealedIntents: sealedIntentsAddr,
    },
    zamaProtocol: chainId === 97 ? ZAMA_BSC_TESTNET : { chainId, mode: "local-fhevm-mock" },
    nearConfidentialIntents: {
      oneClickBaseUrl: process.env.ONE_CLICK_BASE_URL || "https://1click.chaindefuser.com",
      depositType: "CONFIDENTIAL_INTENTS",
      recipientType: "CONFIDENTIAL_INTENTS",
      specVersion: "0.1",
    },
  };

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${networkName}.json`);
  fs.writeFileSync(outPath, JSON.stringify(deployment, null, 2));

  console.log(`\nSaved deployment manifest to: ${outPath}`);
  if (chainId === 97) {
    console.log(`BscScan Testnet: ${ZAMA_BSC_TESTNET.explorer}/address/${sealedIntentsAddr}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
