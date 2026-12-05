# Netsware SDKs

Official Node.js and Python client libraries for the [Netsware API](https://netsware.com): business hours, public holidays for 226 countries and territories, and scheduled jobs that respect business hours.

| Language | Install | Package |
|---|---|---|
| Node.js 18 or later | `npm install netsware-sdk` | [npm](https://www.npmjs.com/package/netsware-sdk) |
| Python 3.8 or later | `pip install netsware-sdk` | [PyPI](https://pypi.org/project/netsware-sdk/) |

Neither SDK has runtime dependencies.

## Quick start

Node.js:

```js
import { Netsware } from 'netsware-sdk';

const client = new Netsware(process.env.NETSWARE_API_KEY);

const status = await client.hours.check({ timezone: 'Asia/Kolkata', country: 'IN' });
console.log(status.isOpen, status.reason, status.nextOpen);
```

Python:

```python
import os
from netsware import Netsware

client = Netsware(os.environ["NETSWARE_API_KEY"])

status = client.hours.check(timezone="Asia/Kolkata", country="IN")
print(status["open"], status["reason"], status["next_open"])
```

## What the SDKs cover

- Open or closed checks in any timezone, with public holidays counted as closed
- Public holidays for 226 countries and territories, including regional calendars
- One-time, recurring and multi-step jobs that follow business hours
- Signed webhook events, verified in one call
- Run history, metrics and monthly usage

Full method list and examples: [netsware.com/sdk](https://netsware.com/sdk). API reference: [netsware.com/docs](https://netsware.com/docs).

Each package has its own README with more examples: [Node.js](packages/sdk/README.md) and [Python](packages/sdk-python/README.md).

## Get an API key

Create a free account at [app.netsware.com](https://app.netsware.com).

## Help

- Bugs and questions about the SDKs: open an issue in this repository. Never include your API key.
- Account and billing: support@netsware.com
- Security reports: see [SECURITY.md](SECURITY.md)

## Releases

Starting with 2.3.1, each release is built and published from this repository by GitHub Actions. npm shows a provenance statement and PyPI an attestation that link each package to its exact source here.

## License

[MIT](LICENSE)
