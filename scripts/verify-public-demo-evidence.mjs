import assert from 'node:assert/strict';
import { Contract, Interface, JsonRpcProvider, solidityPackedKeccak256 } from 'ethers';

// Public receipts only. No wallet, gateway credentials or local order database needed.
const payment = '0x9aa8df915ac46f67dbd0d4120bae3e9d21ea754a2497722babf8963478ef22f1';
const records = [
  { chainId: 133n, rpc: 'https://testnet.hsk.xyz', tx: '0x801db0aa7f4cf454f16c66adae230286f11f0a8c9fc506903503935ed8948dc4' },
  { chainId: 177n, rpc: 'https://mainnet.hsk.xyz', tx: '0x62d046f0a6666a0c0f6d5a760e3f760bd183615e92961d0a51881b9c336b74d7' },
];
const registry = '0x843213FAA21652fcd8F2eEBFb57ba95D91C40b00';
const token = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
const sepolia = new JsonRpcProvider('https://ethereum-sepolia-rpc.publicnode.com');
const providers = records.map(({ rpc }) => new JsonRpcProvider(rpc));
try {
  const [source, sourceNet] = await Promise.all([sepolia.getTransactionReceipt(payment), sepolia.getNetwork()]);
  assert.equal(sourceNet.chainId, 11155111n);
  assert.equal(source?.status, 1);
  const erc20 = new Interface([
    'event Transfer(address indexed from,address indexed to,uint256 value)',
    'event AuthorizationUsed(address indexed authorizer,bytes32 indexed nonce)',
  ]);
  const events = source.logs.filter(log => log.address === token).map(log => erc20.parseLog(log));
  const transfer = events.find(event => event?.name === 'Transfer');
  assert.equal(transfer?.args.value, 20000n);
  assert.ok(events.some(event => event?.name === 'AuthorizationUsed' && event.args.authorizer === transfer.args.from));
  const transferKey = solidityPackedKeccak256(['string','uint256','bytes32'], ['bill-ion/hsp-transfer/v1', sourceNet.chainId, payment]);
  const results = [];
  for (const [i, { chainId, tx }] of records.entries()) {
    const hsk = providers[i];
    const [destination, net] = await Promise.all([hsk.getTransactionReceipt(tx), hsk.getNetwork()]);
    assert.equal(net.chainId, chainId);
    assert.equal(destination?.status, 1);
    const contract = new Contract(registry, [
      'event EvidenceRecorded(bytes32 indexed revision,bytes32 indexed transferKey,bytes32 proof)',
      'function proofOf(bytes32) view returns(bytes32)',
      'function revisionOfTransfer(bytes32) view returns(bytes32)',
    ], hsk);
    const entry = destination.logs.filter(log => log.address === registry)
      .map(log => contract.interface.parseLog(log)).find(event => event?.args.transferKey === transferKey);
    assert.ok(entry, 'Expected registry event for this source transaction');
    assert.equal(await contract.proofOf(entry.args.revision), entry.args.proof);
    assert.equal(await contract.revisionOfTransfer(transferKey), entry.args.revision);
    results.push({ chainId: Number(chainId), registry, record: tx, revision: entry.args.revision, proof: entry.args.proof });
  }
  console.log(JSON.stringify({ testUSDC: '0.02', payment, records: results }, null, 2));
} finally {
  sepolia.destroy();
  providers.forEach(provider => provider.destroy());
}
