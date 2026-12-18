# Proximeter

High-speed, multi-threaded proxy validator built with Node.js worker_threads. Automatically extracts, deduplicates, and tests HTTP, HTTPS, SOCKS4, and SOCKS5 proxies from messy text files.

## Features

- Multi-Threaded Engine: Scales across all available CPU cores with configurable per-thread concurrency (250 workers/thread by default).
- Smart Parsing: Extracts proxies via regex from raw/mixed text (UTF-8 & UTF-16LE), strips duplicates, and defaults raw IP:PORT entries to socks5://.
- Auth & Protocol Support: Supports http, https, socks4, socks4a, socks5, and socks5h—including user:pass@ip:port credentials.
- Real-Time CLI Output: Live progress bar with checks/sec metrics and latency (ms) logging.

## Setup & Usage

### Clone the repository:
```bash
git clone https://github.com
cd Proximeter
```
Use code with caution.

### Install dependencies:
```bash
npm install socks-proxy-agent
```
Use code with caution.

### Add your proxies:
Place your raw proxy list inside data.txt.

### Run Proximeter:
```bash
node index.js
```
Use code with caution.

## Output

- working.txt — Verified, responsive proxies.
- non_working.txt — Dead or timed-out proxies.

## Configuration

Edit the top constants in index.js to tune performance:
```js
const INPUT_FILE = 'data.txt';
const WORKING_FILE = 'working.txt';
const NON_WORKING_FILE = 'non_working.txt';
const TEST_URL = 'http://cloudflare.com';
const CONNECT_TIMEOUT_MS = 1000;
const TOTAL_TIMEOUT_MS = 2500;
const CONCURRENCY_PER_THREAD = 250;
```
Use code with caution.

## Proxy List

[Want a ready Proxy list? click to visit live-proxy-list](https://github.com/mohamedtechturf/live-proxy-list)


## Disclaimer

Intended strictly for network testing, research, and authorized security auditing. Provided "as-is" under the MIT License.
