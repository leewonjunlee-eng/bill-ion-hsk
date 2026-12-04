# HSK submission runbook

The Seoul submission deadline is **December 3, 2026 at 13:00 KST**. The published evidence already covers a real HSP QA payment on Ethereum Sepolia and evidence records on HSK mainnet and testnet. Anyone with Node and RPC access can verify both without a wallet. Run the commands below from the project directory in PowerShell with Node 22.13 or newer and development dependencies installed.

```powershell
npm ci
node scripts/verify-public-demo-evidence.mjs
```

For a judge walkthrough, run `npm start` and open [the walletless demo](http://localhost:4500/demo/hsp.html). The walletless demo runs in the browser. The signed QA flow below uses the local server and persistent databases. A new QA payment is optional. The existing [Sepolia payment](https://sepolia.etherscan.io/tx/0x9aa8df915ac46f67dbd0d4120bae3e9d21ea754a2497722babf8963478ef22f1) can also be used for the mainnet evidence step.

## December 1 rehearsal with a separate receipt

Choose one new run name **only for an intentionally separate receipt**. A name selects a persistent room in the same SQLite database; restarting with that name resumes it. Preserve the room, orders and evidence databases. Never reset a run, switch names, or delete a database to retry a payment. If a submission times out, reconcile the original revision. The split has a 24-hour expiry. Stop on an expired or unresolved order and inspect its state.

Use two PowerShell windows from the same checkout. In **both** windows set exactly the same run name before starting the server or exporting. Use lowercase letters, digits and hyphens, starting with a letter or digit, at most 40 characters. Example for one intentionally new December 1 rehearsal:

```powershell
$env:BILLION_HSP_RUN = 'seoul-dec01-rehearsal'
```

In **window 1** use a local development configuration with the in-memory app store, Firebase project unset, and no production environment. The HSP room itself persists on disk.

```powershell
$env:DEV_SEED = '1'
$env:BILLION_HSP_DEMO = '1'
npm start
```

Open [the local persistent room](http://127.0.0.1:4500/hsp-demo.html). On the draft, enable B’s decrease rule. Review B’s dispute, check the proposed split and send it as A. Try the old request, then try the revised request before C approves. Check the evidence shown beside C’s increase from $30 to $35, then approve it. The local buttons demonstrate application consent. QA still requires three participant wallet signatures for this exact revision.

In **window 2**, create a fresh private output directory outside the checkout for the new receipt. Keep the server open. On a resumed run use the existing directory and files; start from the last recorded state. Commands in each following block depend on the preceding block succeeding.

```powershell
$runDir = Join-Path (Split-Path -Parent (Get-Location).Path) "private/$env:BILLION_HSP_RUN"
if (Test-Path -LiteralPath $runDir) { throw 'Directory exists. Resume this receipt from its saved files.' }
New-Item -ItemType Directory -Path $runDir -ErrorAction Stop | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding($false)
$wallets = Join-Path $runDir 'wallets.json'
$manifest = Join-Path $runDir 'manifest.json'
$approvals = Join-Path $runDir 'bill-ion-qa-approvals.json'
$order = Join-Path $runDir 'order.json'
$prepared = Join-Path $runDir 'prepared.json'
$request = Join-Path $runDir 'wallet-request.json'
$signature = Join-Path $runDir 'wallet-signature.txt'
```

Enter three distinct public addresses for A, B and C when prompted. B needs at least 0.02 Circle test USDC on **Ethereum Sepolia, chain 11155111** for the illustrated split. Keep private keys in the wallet. A, B and C should have control of their respective wallets. Use a machine with access to the HSP QA gateway.

```powershell
$cfg = [ordered]@{
  chainId = 11155111
  token = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
  merchantName = 'Bill:ION'
  wallets = @{ a = (Read-Host 'A payee address'); b = (Read-Host 'B payer address'); c = (Read-Host 'C address') }
}
[IO.File]::WriteAllText($wallets, ($cfg | ConvertTo-Json), $utf8)
$export = node scripts/export-hsp-qa-room.mjs $wallets $manifest
if ($LASTEXITCODE -ne 0) { throw 'Manifest export failed.' }
$revision = ($export | Out-String | ConvertFrom-Json).revisionCommitment
$revision
```

1. Open [participant approval](http://127.0.0.1:4500/hsp-wallet-approval.html) in a wallet-enabled browser. Load the manifest, check the revision, chain, amount and addresses, and sign the approval message with A, B and C. Switch accounts on the same page, retaining its collected signatures. Save the download as `bill-ion-qa-approvals.json` in the run directory.
2. Create the gateway order. Keep its flow ID and payment request ID. If the outcome is uncertain, retain the IDs and database for reconciliation.

```powershell
node scripts/create-hsp-qa-order.mjs $manifest $approvals $order
if ($LASTEXITCODE -ne 0) { throw 'Inspect the order state before proceeding.' }
$walletJson = node scripts/prepare-hsp-qa-signature.mjs $order $prepared
if ($LASTEXITCODE -ne 0) { throw 'Payment preparation failed.' }
[IO.File]::WriteAllText($request, ($walletJson -join [Environment]::NewLine), $utf8)
```

3. Open [payment signing](http://127.0.0.1:4500/hsp-payment-sign.html). Load `wallet-request.json`. Select **B on Ethereum Sepolia**, verify the Circle token, B → A addresses, amount and expiry, then sign the typed authorization and save `wallet-signature.txt` to the run directory.
4. Submit once in an interactive terminal. Type the displayed payment request ID only after reviewing the details. An ambiguous reply can follow a successful transfer. Use the verifier below for all subsequent checks on this payment.

```powershell
node scripts/submit-hsp-qa-payment.mjs $revision $prepared $signature
```

```powershell
node scripts/verify-hsp-qa-payment.mjs $revision
```

Allow time for confirmations and query again as needed. A completed run returns `VERIFIED` and stores the matched HSP and chain evidence. Save the flow ID, source chain and transaction hash for the submission. Keep private order data, signature files, salts and SQLite databases outside published artifacts and recordings.

## HSK mainnet registry

The registry is deployed on **HSK mainnet, chain 177**, at `0x843213FAA21652fcd8F2eEBFb57ba95D91C40b00` ([record](https://hsk.blockscout.com/tx/0x62d046f0a6666a0c0f6d5a760e3f760bd183615e92961d0a51881b9c336b74d7)). The steps below show how it was done. Mainnet deployment and recording each spend HSK for gas; the December 1 run cost about 0.135 HSK in total. Use the designated writer wallet for both. Its address is immutable. The transfer itself remains on its source chain.

In the window containing the private run directory, prepare the unsigned mainnet transaction. The December 1 rehearsal payment is optional for this step. Use an empty private output directory if running this section on its own.

```powershell
$writer = Read-Host 'Designated HSK mainnet writer address'
$deployJson = node scripts/prepare-evidence-registry-deployment.mjs 177 $writer
if ($LASTEXITCODE -ne 0) { throw 'Deployment preparation failed.' }
[IO.File]::WriteAllText((Join-Path $runDir 'deploy.json'), ($deployJson -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
```

Open [registry transaction review](http://127.0.0.1:4500/registry-send.html), load `deploy.json`, select chain 177 and inspect the transaction in the writer’s wallet. After confirmation, obtain the **contract address** from the deployment receipt. Use the artifact produced by `node scripts/build-evidence-registry.mjs` for source verification so compiler settings and metadata match.

```powershell
$registry = Read-Host 'Deployed HSK mainnet contract address'
$flow = '8b41a3b8-f008-4ba0-8c34-fd8b85954a83'
$recordJson = node scripts/prepare-evidence-record.mjs 177 $registry $writer $flow
if ($LASTEXITCODE -ne 0) { throw 'Record preparation failed. Check the verified local order and live source receipt.' }
[IO.File]::WriteAllText((Join-Path $runDir 'record.json'), ($recordJson -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
```

The example flow is the November 30 verified payment and requires its original local orders and evidence databases. To record a separately verified new payment, use its flow ID instead. If preparation returns `alreadyRecorded`, read back the existing record. Otherwise load `record.json` on the registry review page, check chain 177 and the destination contract, then send from the writer wallet. Confirm the event and registry mappings before adding the mainnet deployment and record links to the submission.

## Submission check

- Review the actual hosted build from a fresh browser and confirm that its walkthrough, evidence and video match the intended submission. A local change does not update the existing public host.
- Check that a judge can reach the code, video, source-chain receipt and HSK registry record without signing in. Preserve the separation between mock reservation, HSP QA settlement, and the HSK testnet and mainnet evidence records.
- Credit the original app and identify the hackathon additions in [the submission](../SUBMISSION.md). Teammate consent was obtained on November 27. Confirm the public team name, Git URL and final submission in DoraHacks.
