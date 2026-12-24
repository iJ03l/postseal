# Developer-kit testnet run

Status: tested with synthetic data. This run used a synthetic token, the dstack simulator, the `test-fakes` wasm, and a mock shield. It is not a Google token, not real TDX hardware, and not Confidential Intents.

Attestation has not yet run on real TDX hardware.

The updated contract stores the audience on each claim and publishes `key_admin()` and `owner()`. On both deployed test contracts, `key_admin` and `owner` are the deploying account.

## Accounts

- Synthetic escrow: `postseal-escrow-82b1b85f.testnet`
- Mock intents: `postseal-mock-a2409335.testnet`
- Sender: `postseal-sender-51c016b9.testnet`
- Google registry escrow: `postseal-google-2aa993cf.testnet`

## Transactions

| Step | Result | Link |
| --- | --- | --- |
| Deploy mock | succeeded | https://testnet.nearblocks.io/txns/EMyWwuRA9aprCM3Zj2jTBQaM5GSaxKjA3q5AJbuX8dNH |
| Init mock | succeeded | https://testnet.nearblocks.io/txns/EiVvqdWJbor4jg8aozfymV41Eke3CrgkzbVJjeRrCBji |
| Deploy escrow | succeeded | https://testnet.nearblocks.io/txns/2EvRwEGcTHbC3oHdyUeADaLYjL8mK1SShMLV9tzDZYT5 |
| Init escrow | succeeded | https://testnet.nearblocks.io/txns/CLTL5ZwEXpEDvqoxD2AnrPAQ9vEB3VSXVoXeukis6Dm5 |
| Create claim 1 | succeeded | https://testnet.nearblocks.io/txns/GZbqcaLta1x24AbJ4ahWc4M5hHKnVuBhTGiDuTGKjinD |
| Claim through the simulator prover | succeeded | https://testnet.nearblocks.io/txns/Hvx6Na9N26kJhgkZZqcXe5LdmiPUReRfHs7z47VM7MsZ |
| Double claim | failed as expected | https://testnet.nearblocks.io/txns/4s1n6Znponaj858VM8oWcMeXi4wwXD8m7XWEFL7nvgWv |
| Create claim 2 | succeeded | https://testnet.nearblocks.io/txns/EkmV1aQGhVZ7JPwDmBfRLj2qu6VbMnHTU5Z3ZJDZ9f9K |
| Replay onto another claim | failed as expected | https://testnet.nearblocks.io/txns/J3ksHHyKw9WG8QNtKuN2SFkMKK7ztrUcc6Z5EcdEe6T3 |
| Redirected payout | failed as expected | https://testnet.nearblocks.io/txns/F8kyrxzcPdM2mX16mbLNhmprDzK8KstYsGVp4nejxKiK |
| Refund after expiry | succeeded | https://testnet.nearblocks.io/txns/GTw339YiGD1fYkLn967rHE64JfB2kfchHiPDYxFoT2pn |
| Deploy Google registry escrow | succeeded | https://testnet.nearblocks.io/txns/tku6WTgTMrqKznqXnoLjLgpvzJGAHXZi5QZP8XTqxzX |
| Init Google registry escrow | succeeded | https://testnet.nearblocks.io/txns/75k36Ca8XJw3XxSF6gfuugyKE89JoCCYC8t4UGDBjXkV |
| Create Google registry claim | succeeded | https://testnet.nearblocks.io/txns/5viFHuBa5HazpZ35y4zC76wLnthKWu7Web6H6TygMtDf |
| Google registry rejects synthetic key | failed as expected | https://testnet.nearblocks.io/txns/3DsVjiPEnzrP6SBKEXDXigWgZcFj84YWCL614tYrr3SY |

Claim gas burnt on the successful synthetic claim was 69146291938550.

A first attempt failed because the token key did not match the prover key. That attempt is not listed here. The successful run used the matching synthetic key.
