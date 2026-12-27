# RESALE.de lathe and CNC price watch for n8n

**RESALE.de only. One category per run.** Follow published net EUR quotes on the German industrial machinery marketplace. The default sample covers metal lathes. Choose `metal_cnc_boring` for drilling, boring and machining centers including CNC. The default does not search both categories together. The marketplace can include sellers outside Germany.

For used equipment buyers, a cheaper listing is useful only when the price basis and machine condition still match. This workflow excludes requests for quotes and separates VAT or condition changes from comparable price cuts.

**Free MIT template. Paid [RESALE.de Apify Actor](https://apify.com/evliya/de-resale-scraper).** At the example Starter rate of $2.70 per 1,000 results and zero start fee, five results cost $0.0135. A 200-result sample costs about $0.54 per week. Manual previews also use paid data. Charges depend on the Actor results returned, including any rows screened out later. Check current plan prices and any hosting or delivery costs separately.

[Workflow JSON](./workflow-de-cnc-price-watch.json) · [Publication kit](./PUBLISH_KIT.md) · [Offline checks](./test/verify_workflow.mjs)

## Set up in three steps

1. **Import.** Download the raw [workflow JSON](./workflow-de-cnc-price-watch.json). In n8n select **… → Import from File**. Create one Header Auth credential with name `Authorization` and value `Bearer <APIFY_TOKEN>` in Credentials. Select it on **Start DE**, **Poll DE** and **Read DE**. The token needs permission to run the Actor, read run status and fetch the dataset.
2. **Preview.** Keep notifications disabled. Run **Manual preview** once, then open **Build brief → Output → JSON**. Review `text`, `report.excluded` and the sample records. Previews skip snapshot writes and notification delivery. For a free local check use the offline tests.
3. **Select and publish.** Choose your category in **Watch settings**, configure any desired destination, then publish or activate the workflow for **Mondays at 08:00 Europe/Berlin**. The first successful scheduled execution establishes a baseline. The next compares with the last successful sample.

## Select one of 13 industrial categories

**Default input** · `evliya/de-resale-scraper` · `pricedOnly` supported from build 0.1.4

```json
{"category":"metal_lathes","pricedOnly":true,"maxItems":5,"includeDetails":true}
```

Change `category` in **Watch settings** using one exact key below. Keep `pricedOnly: true`. The workflow checks the category and the result limit of 1–200 before starting. Changing settings starts a fresh baseline. To follow both lathes and machining centers every week, use two separate copies with independent baselines and budgets.

| Category key | Search |
| --- | --- |
| `metal_lathes` | Lathes and turning machines (default) |
| `metal_cnc_boring` | Drilling, boring and machining centers including CNC |
| `metal_milling` | Milling machines |
| `metal_grinding` | Grinding machines |
| `metal_presses` | Industrial presses |
| `metal_sheet` | Sheet metal machinery |
| `woodworking_planers` | Planers and moulders |
| `woodworking_saws` | Industrial saws |
| `plastics_injection` | Injection molding |
| `packaging_filling` | Filling and bottling lines |
| `food_bakery` | Bakery and confectionery machinery |
| `printing_finishing` | Print finishing and folding |
| `power_generators` | Power generators |

## Example weekly brief

Synthetic rows. Verify each original listing for condition, tax treatment, included tooling, loading and transport.

| Group | Listing | Previous | Current | Interpretation |
| --- | --- | ---: | ---: | --- |
| Net price drop | DE:42 | €20,000 | €18,000 | 10% lower on the same used machine with matching VAT terms |
| Manual review | DE:18 | €14,500 | €13,000 | VAT flag changed |
| Manual review | DE:80 | €37,500 | €32,000 | Condition changed from refurbished to used |
| New to sample | DE:55 | — | €7,800 | First observation in this sample |
| Not seen in sample | DE:14 | €9,600 | — | May have lost its price or fallen outside the scan window |

### Two checks before a price alert

1. **Eligibility.** Both the upstream `pricedOnly` filter and **Screen EUR offers** protect the sample. Require `priceOnRequest === false`, `priceCurrency === "EUR"` and a positive finite numeric `priceEurNet` that rounds to at least one cent. The screen excludes “Preis auf Anfrage”, missing amounts, numeric strings and foreign currencies. `report.excluded` counts rejected rows that reached n8n. Rows already removed by the Actor are outside those counts. An entirely ineligible batch fails and keeps the previous baseline.
2. **Comparison.** Match `listingId` and recheck both dates. Require matching explicit boolean `vatExcluded` flags and the same known `conditionEn`. Missing terms and changed terms require manual review. Matching conditions can include other disclosed grades besides used. Inspect the condition in each alert. Amounts are compared in euro cents and drops sorted by percentage. Neither `priceOriginal` nor USD estimates decide the comparison.

## Optional notifications

All three delivery nodes ship disabled. Choose any you need in your private workflow. Scheduled runs can send a baseline or a zero-drop brief. If you leave everything disabled, read **Build brief** in saved executions.

| Node | Credential | Destination and payload |
| --- | --- | --- |
| Send to Slack | Slack access token with permission to post | `WATCH_DE_SLACK_CHANNEL` holds the channel ID. Invite the app and receive a short text brief. |
| Send by email | SMTP | `WATCH_DE_FROM` and `WATCH_DE_TO` identify the sender and recipient. Sends subject and plain text. |
| POST report | Separate Header Auth for your receiver | `WATCH_DE_WEBHOOK_URL` is a trusted HTTPS endpoint that accepts the full JSON report and returns a direct 2xx response. |

Use n8n Variables where available. Alternatively replace the destination expressions with private fixed values in your own copy. Store secrets in Credentials only. Keep credentials out of URLs. Never attach the Apify token to the destination. Use only authorized channels and recipients. Avoid sharing a configured export.

The compact text shows group counts and selected examples. The JSON report includes `drops`, `review`, `newlySeen` and `notSeen` with recognized source links. Listings can move outside the sampled window. First appearance does not establish a publication date. Absence cannot establish a completed transaction.

## Polling, snapshots and recovery

- Each [Actor start](https://docs.apify.com/api/v2/actors-runs-post) requests 512 MB and a 600-second run timeout. The start request is outside the loop. HTTP request retries and redirects are disabled. Each request has a 30-second timeout. The input guard blocks unsupported categories and requires pricedOnly to stay enabled.
- For a pending run the workflow [checks its original ID](https://docs.apify.com/api/v2/actor-run-get) every 15 seconds, at most 40 times per source. `FAILED`, `TIMED-OUT`, `ABORTED`, an abort or timeout in progress, unexpected states, mismatched IDs and HTTP errors stop execution. **Check Apify Runs before starting again.** A lost response can leave a billable run active. The workflow never automatically restarts or cancels it.
- Only `SUCCEEDED` opens the [dataset read](https://docs.apify.com/api/v2/dataset-items-get). The full JSON array stays in one HTTP response. The read limit of 201 detects overflow above the 200-row maximum. Empty, split, oversized or truncated batches and missing or duplicate IDs stop before saving.
- **Save on schedule** replaces `$getWorkflowStaticData('global').weekly` with a compact snapshot on the schedule path. n8n persists changes after successful active runs. Check `report.previousAt` after a missed week. Manual previews may have no access to saved state. [Workflow static data](https://docs.n8n.io/code/cookbook/builtin/get-workflow-static-data/) is experimental and suited to small samples. Avoid concurrent executions. Use a database if you need long-term history.
- An enabled output failure stops the workflow. An earlier destination may already have received its message. Check execution history before resending. Saved executions can contain full responses. Limit access and retention.

## Verification scope (offline logic tests vs live checks)

Run from a clean repository with Node.js 18 or newer:

```sh
node test/verify_workflow.mjs
```

No packages, secrets or network access are needed. The 51 checks execute the workflow JavaScript against **mocked HTTP responses** (verifying graph structure, input guards, polling bounds, EUR-cents/VAT/condition rules, preview isolation, and zero embedded secrets). They do **not** execute real Apify API calls, real n8n runtime imports, crash/concurrency persistence tests, or live Slack/SMTP/Webhook deliveries — those remain separate live checks inside your own n8n account.

Note on state & retries: `$getWorkflowStaticData('global').weekly` is single-instance only and commits when a scheduled execution finishes cleanly. Enable one delivery channel per workflow (or deduplicate downstream) and avoid concurrent runs.

## Use and disclosure

Evliya Studio maintains this free workflow and the paid Actor. The [MIT license](./LICENSE) covers the repository files. Third-party data and services have their own terms. Review applicable permissions, usage limits and privacy requirements before collecting or forwarding data. Verify the original offer before making a decision.

## Optional implementation & debugging services

Need custom screening filters, Google Sheets integration with contacted-status tracking, or help debugging an existing Apify + n8n workflow? Evliya Studio offers fixed-scope asynchronous implementation services (without limiting this free MIT template): [evliya.cn/#services](https://evliya.cn/#services)

[More Evliya Studio templates & Actors](https://apify.com/evliya)
