// Code made by mohamedtechturf under the MIT license


const fs = require('fs');
const fsp = require('fs/promises');
const http = require('http');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { SocksProxyAgent } = require('socks-proxy-agent');

// ================= CONFIGURATION =================
const INPUT_FILE = 'data.txt';
const WORKING_FILE = 'working.txt';
const NON_WORKING_FILE = 'non_working.txt';
const TEST_URL = 'http://cloudflare.com';
const CONNECT_TIMEOUT_MS = 1000;
const TOTAL_TIMEOUT_MS = 2500;
const CONCURRENCY_PER_THREAD = 250;
// =================================================

process.on('uncaughtException', () => {});
process.on('unhandledRejection', () => {});

// ==================== WORKER THREAD ====================
if (!isMainThread) {
  const { proxies, concurrency } = workerData;
  let index = 0;

  function testSingleProxy(proxyUrl) {
    return new Promise((resolve) => {
      let settled = false;
      const start = Date.now();
      let agent;
      let req;

      const finish = (working, ms = 0) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        if (req) {
          try {
            req.destroy();
          } catch {}
        }
        if (agent) {
          try {
            agent.destroy();
          } catch {}
        }
        resolve({ proxy: proxyUrl, working, ms });
      };

      const hardTimer = setTimeout(() => finish(false), TOTAL_TIMEOUT_MS);

      try {
        if (proxyUrl.startsWith('socks')) {
          agent = new SocksProxyAgent(proxyUrl, {
            timeout: CONNECT_TIMEOUT_MS,
            keepAlive: false,
          });
          req = http.get(
            TEST_URL,
            {
              agent,
              timeout: CONNECT_TIMEOUT_MS,
              headers: { Connection: 'close' },
            },
            (res) => {
              res.resume();
              finish(res.statusCode === 204 || res.statusCode === 200, Date.now() - start);
            }
          );
        } else {
          const parsed = new URL(proxyUrl);
          const headers = { Host: 'cloudflare.com', Connection: 'close' };

          if (parsed.username || parsed.password) {
            const auth = Buffer.from(
              `${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`
            ).toString('base64');
            headers['Proxy-Authorization'] = `Basic ${auth}`;
          }

          req = http.request(
            {
              host: parsed.hostname,
              port: parsed.port || 8080,
              method: 'GET',
              path: TEST_URL,
              headers,
              timeout: CONNECT_TIMEOUT_MS,
            },
            (res) => {
              res.resume();
              finish(res.statusCode === 204 || res.statusCode === 200, Date.now() - start);
            }
          );
          req.end();
        }

        req.on('timeout', () => finish(false));
        req.on('error', () => finish(false));
      } catch {
        finish(false);
      }
    });
  }

  async function runPool() {
    const workers = Array.from({ length: Math.min(concurrency, proxies.length) }, async () => {
      while (index < proxies.length) {
        const current = index++;
        const result = await testSingleProxy(proxies[current]);
        parentPort.postMessage(result);
      }
    });

    await Promise.all(workers);
    parentPort.postMessage({ done: true });
  }

  runPool();
  return;
}

// ==================== MAIN THREAD ====================
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
};

async function readProxiesFromFile(filePath) {
  const buffer = await fsp.readFile(filePath);
  const text =
    buffer[0] === 0xff && buffer[1] === 0xfe
      ? buffer.toString('utf16le')
      : buffer.toString('utf8').replace(/\u0000/g, '');

  const proxyRegex =
    /(?:(socks5h?|socks4a?|https?):\/\/)?(?:[^\s:@]+:[^\s:@]+@)?(?:\d{1,3}\.){3}\d{1,3}:\d{2,5}/gi;
  const matches = text.match(proxyRegex) || [];

  const normalized = matches.map((entry) =>
    /^[a-z0-9]+:\/\//i.test(entry) ? entry : `socks5://${entry}`
  );

  const unique = [...new Set(normalized)];

  return {
    rawMatchesCount: matches.length,
    uniqueProxies: unique,
    duplicatesRemoved: matches.length - unique.length,
  };
}

async function main() {
  const startTime = Date.now();

  try {
    const { rawMatchesCount, uniqueProxies: proxies, duplicatesRemoved } =
      await readProxiesFromFile(INPUT_FILE);

    const total = proxies.length;
    if (total === 0) {
      console.log(`${colors.yellow}No valid proxies found in ${INPUT_FILE}${colors.reset}`);
      return;
    }

    const cpuCount = Math.max(1, os.cpus().length);
    const totalConcurrency = cpuCount * CONCURRENCY_PER_THREAD;

    console.log(
      `${colors.cyan}${colors.bright}Found ${rawMatchesCount} proxies (${total} unique, ${duplicatesRemoved} duplicates skipped).${colors.reset}`
    );
    console.log(
      `${colors.yellow}Launching ${cpuCount} CPU threads x ${CONCURRENCY_PER_THREAD} workers = ${totalConcurrency} total concurrent checks...${colors.reset}\n`
    );

    const workingStream = fs.createWriteStream(WORKING_FILE, { flags: 'w' });
    const nonWorkingStream = fs.createWriteStream(NON_WORKING_FILE, { flags: 'w' });

    let checked = 0;
    let workingCount = 0;
    let failedCount = 0;
    let finishedThreads = 0;

    function updateStatusLine() {
      const elapsedSec = Math.max((Date.now() - startTime) / 1000, 0.1);
      const speed = Math.round(checked / elapsedSec);
      const pct = ((checked / total) * 100).toFixed(1);

      process.stdout.write(
        `\r\x1b[K${colors.dim}[${checked}/${total} - ${pct}%]${colors.reset} ` +
          `${colors.green}✓ ${workingCount}${colors.reset} | ` +
          `${colors.red}✗ ${failedCount}${colors.reset} ` +
          `${colors.yellow}(${speed}/sec)${colors.reset}`
      );
    }

    const statusInterval = setInterval(updateStatusLine, 200);

    const chunkSize = Math.ceil(total / cpuCount);
    const chunks = [];
    for (let i = 0; i < total; i += chunkSize) {
      chunks.push(proxies.slice(i, i + chunkSize));
    }

    await new Promise((resolveAll) => {
      for (const chunk of chunks) {
        const worker = new Worker(__filename, {
          workerData: { proxies: chunk, concurrency: CONCURRENCY_PER_THREAD },
        });

        worker.on('message', (msg) => {
          if (msg.done) {
            finishedThreads++;
            if (finishedThreads === chunks.length) resolveAll();
            return;
          }

          checked++;
          if (msg.working) {
            workingCount++;
            workingStream.write(`${msg.proxy}\n`);

            process.stdout.write(
              `\r\x1b[K${colors.green}${colors.bright}[SUCCESS]${colors.reset} ${msg.proxy} ${colors.cyan}(${msg.ms}ms)${colors.reset}\n`
            );
            updateStatusLine();
          } else {
            failedCount++;
            nonWorkingStream.write(`${msg.proxy}\n`);
          }
        });

        worker.on('error', () => {
          finishedThreads++;
          if (finishedThreads === chunks.length) resolveAll();
        });
      }
    });

    clearInterval(statusInterval);
    updateStatusLine();

    await Promise.all([
      new Promise((res) => workingStream.end(res)),
      new Promise((res) => nonWorkingStream.end(res)),
    ]);

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log(`\n\n${colors.bright}================ SUMMARY ================${colors.reset}`);
    console.log(
      `${colors.cyan}Total Checked:${colors.reset} ${total} in ${colors.yellow}${elapsedSec}s${colors.reset}`
    );
    console.log(
      `${colors.green}${colors.bright}Success:      ${colors.reset} ${colors.green}${workingCount}${colors.reset} -> saved to ${colors.bright}${WORKING_FILE}${colors.reset}`
    );
    console.log(
      `${colors.red}${colors.bright}Failed:       ${colors.reset} ${colors.red}${failedCount}${colors.reset} -> saved to ${colors.bright}${NON_WORKING_FILE}${colors.reset}`
    );
    console.log(`${colors.bright}=========================================${colors.reset}`);
  } catch (err) {
    console.error(`\n${colors.red}${colors.bright}Error:${colors.reset} ${err.message}`);
  }
}

main();
