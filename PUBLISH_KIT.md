# RESALE.de lathe and CNC price watch · Publishing kit

This template reads RESALE.de only. Each run samples one of 13 categories. The default is metal lathes. Submit the original `workflow-de-cnc-price-watch.json`.

## n8n submission

### Title

Track RESALE.de lathe or CNC prices with Apify

### Short description

Compare published net EUR offers on RESALE.de each Monday. Start with metal lathes or choose machining centers including CNC. Exclude quote requests and review changes in VAT or machine condition.

### Who this is for

Machine tool buyers, dealers and procurement teams following the German industrial marketplace RESALE.de. Choose one category per workflow. The marketplace can include machines outside Germany. Other sites are outside this template.

### How it works

1. Manual preview and Monday scheduling share a category check. The workflow starts one paid Actor, polls the same run ID and fetches the full dataset on success.
2. Only positive numeric net EUR offers with an explicit false request flag enter the sample. The comparison matches listing IDs, rechecks both offers and separates VAT or condition changes from genuine price decreases. An empty eligible sample cannot replace the previous baseline.
3. The brief groups price cuts, review items, new observations and listings missing from this sample. Optional Slack and email nodes send text. The webhook can send all groups in JSON. Successful scheduled executions store one compact snapshot.

### Setup steps

1. Import and create one Header Auth credential using `Authorization` and `Bearer <APIFY_TOKEN>`. Select it on Start DE, Poll DE and Read DE.
2. In Watch settings keep `pricedOnly: true`. Start with `metal_lathes` or choose `metal_cnc_boring` for drilling, boring and machining centers. Run Manual preview and inspect Build brief. A preview uses paid results without saving or sending.
3. Add destination credentials and private settings if desired. Enable only the required outputs. Publish for Mondays at 08:00 Berlin time. The first successful schedule establishes a baseline. Changing categories resets it.

### Requirements and costs

This free template uses the paid [RESALE.de Actor](https://apify.com/evliya/de-resale-scraper), maintained by Evliya Studio. Five results cost $0.0135 at an example Starter rate of $2.70 per 1,000 with no start fee. Confirm current prices and permissions. Check Apify Runs before repeating an interrupted request.

### Suggested tags

Apify, RESALE.de, CNC, machine tools, price monitoring, procurement, Slack, email, webhook

### Suggested categories

Data & Analytics, Productivity

---

## Community post

### A €20,000 lathe became “price on request”. How should a weekly n8n monitor handle it?

A small test that caught a bug in my comparison logic was to feed it three snapshots of the same listing.

| Week | Displayed amount | Request flag |
| --- | --- | --- |
| 1 | €20,000 | false |
| 2 | missing | true |
| 3 | €18,500 | false |

Converting the second amount with `Number(null)` produces zero. That creates a fake 100% discount and an equally misleading rebound.

I now split the work into two steps. The first decides which offers can enter a priced sample. The second checks whether the terms match across snapshots.

```js
function eligible(r) {
  return r.priceOnRequest === false &&
    r.priceCurrency === 'EUR' &&
    Number.isFinite(r.priceEurNet) &&
    r.priceEurNet > 0 &&
    Number.isSafeInteger(Math.round(r.priceEurNet * 100)) &&
    Math.round(r.priceEurNet * 100) > 0;
}
function compare(a, b) {
  if (a.listingId !== b.listingId || !eligible(a) || !eligible(b)) return 'skip';
  if (typeof a.vatExcluded !== 'boolean' || a.vatExcluded !== b.vatExcluded) return 'review VAT';
  if (!a.conditionEn || a.conditionEn === 'unknown' || a.conditionEn !== b.conditionEn) return 'review condition';
  const cents = r => Math.round(r.priceEurNet * 100);
  return cents(b) < cents(a) ? 'drop' : 'no drop';
}
```

In n8n I retain the last successful priced sample and show its capture time. If the second week has no eligible rows at all, I stop before writing. Week three can then compare with week one and show the gap. If other machines kept week two valid, this particular lathe returns as newly seen in the priced sample.

The same principle helps with polling. Start once, loop only over the status request and fetch rows after success. A network timeout on the start tells me too little to justify another paid request.

Would you prefer a separate last-seen price history for machines that move in and out of the priced sample?

---

## Before publishing

- Run `node test/verify_workflow.mjs` on the six clean repository files. Keep the original JSON separate from private exports.
- Check the sticky notes, schedule and destination fields on import. Use your own account for any paid preflight. Verify the receiving destination before sharing with a team.
- Follow the [creator instructions](https://support.n8n.io/article/becoming-an-n8n-template-creator-and-getting-help) and submit via the [Creator Dashboard](https://creators.n8n.io/). Copy the title, short description and sections from Who this is for through Requirements and costs. Select available matching categories and tags. Disclose paid dependencies and any authorship details requested.
- For a forum, copy only the technical post. Respect local rules and disclose your role if you discuss a service you maintain.
