const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const nombre = process.argv[2] || 'chromium';
const motor = require('@playwright/test')[nombre];
const W = process.env.WEB; // Sirve los archivos sin cabeceras especiales, como GitHub Pages.
const T = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.html': 'text/html',
};
http
  .createServer((q, r) => {
    const p = path.join(W, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    const f = p.endsWith('/') ? `${p}index.html` : p;
    if (!f.startsWith(W) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      r.writeHead(404);
      return r.end();
    }
    r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  })
  .listen(8099, '127.0.0.1', async () => {
    const b = await motor.launch({
      ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
    });
    const p = await b.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    p.on('console', (m) => console.log('consola', m.text()));
    await p.goto('http://localhost:8099/');
    console.log('aislada sin truco', await p.evaluate(() => crossOriginIsolated));
    await p.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await p.reload();
    console.log('aislada tras recargar', await p.evaluate(() => crossOriginIsolated));
    const SQL = [
      'CREATE DATABASE d',
      'USE d',
      'CREATE TABLE emp (dpi varchar(20) PRIMARY KEY, nombre varchar(50))',
      'CREATE TABLE aviso (t varchar(99))',
      "CREATE TRIGGER tr AFTER INSERT ON emp FOR EACH ROW BEGIN INSERT INTO aviso VALUES (CONCAT('entro ', NEW.nombre)); END",
      "INSERT INTO emp VALUES ('1','Ana'),('2','Luis')",
    ];
    let fallos = 0;
    const medir = async (n, f) => {
      try {
        console.log(nombre, n, JSON.stringify(await p.evaluate(f, SQL)));
      } catch (e) {
        fallos++;
        console.log(nombre, n, 'FALLO', e.message.slice(0, 600));
      }
    };
    await medir('mysql', async (SQL) => {
      const t = performance.now();
      const { MySQL } = await import('/mysql/src/browser.mjs');
      const db = await MySQL.create();
      const a = performance.now() - t;
      for (const s of SQL) await db.query(s);
      const r = await db.query('SELECT @@version v, t FROM aviso ORDER BY t');
      const x = { abrir: Math.round(a), todo: Math.round(performance.now() - t), r: r.rows };
      await db.close();
      return x;
    });
    await medir('mariadb', async (SQL) => {
      const t = performance.now();
      const m = await import('/maria/mysql2-driver.mjs');
      const db = await m.createConnection();
      const a = performance.now() - t;
      for (const s of SQL) await db.query(s);
      const [r] = await db.query('SELECT @@version v, t FROM aviso ORDER BY t');
      const x = { abrir: Math.round(a), todo: Math.round(performance.now() - t), r };
      await db.end();
      return x;
    });
    await medir('bitsql', async () => {
      const t = performance.now();
      const w = (await WebAssembly.instantiateStreaming(fetch('/bit/bitsql.wasm'), {})).instance
        .exports;
      const a = performance.now() - t;
      const ev = new Uint8Array(await (await fetch('/bit/eventos.bin')).arrayBuffer());
      const v = new DataView(ev.buffer);
      const seed = ev.slice(8, 16);
      const n = 'app',
        c = new Uint8Array(8 + 8 + 1 + 4 + 4 + n.length);
      c.set(seed, 0);
      const cv = new DataView(c.buffer);
      cv.setBigInt64(8, 100000000n, true);
      cv.setUint32(17, 1, true);
      cv.setUint32(21, 3, true);
      c.set(new TextEncoder().encode(n), 25);
      const put = (b) => {
        w.reserve(b.length);
        new Uint8Array(w.memory.buffer, 0, b.length).set(b);
        return b.length;
      };
      w.create(put(c));
      let i = 16,
        todo = '';
      while (i < ev.length) {
        const s = i,
          k = ev[i];
        i += 13;
        const by = () => {
          const l = v.getUint32(i, true);
          i += 4 + l;
        };
        if (k === 1) by();
        else if (k === 7 || k === 8 || k === 6) i += 8;
        else if (k === 9) {
          const _m = v.getUint32(i - 4, true);
          let q = v.getUint32(i, true);
          i += 4;
          while (q--) {
            by();
            i += 8;
          }
        } else if (k === 5) throw Error('http');
        const l = w.handle(put(ev.slice(s, i)));
        todo += new TextDecoder('latin1').decode(new Uint8Array(w.memory.buffer, 0, l).slice());
      }
      return {
        abrir: Math.round(a),
        todo: Math.round(performance.now() - t),
        r: todo.replace(/\0/g, '').match(/entro (Ana|Luis)/g),
      };
    });
    await medir('tsql de Microsoft', async () => {
      const t = performance.now();
      const m = await import('/tsql/dist/browser.js');
      await m.initMssqlParser({ assetsPath: '/tsql/assets/wasm' });
      const a = performance.now() - t;
      const e = (x) => m.parse(x).errors.map((y) => [y.line, y.message]);
      const r = [
        e('CREATE TRIGGER t ON emp AFTER INSERT AS\nBEGIN\n  SELECT 1;\nEND'),
        e('CREATE TRIGGER t ON emp AFTER INSERT AS\nBEGIN\n  SELEC 1 FRM x;\nEND'),
      ];
      return { abrir: Math.round(a), todo: Math.round(performance.now() - t), r };
    });
    await medir('plsql', async () => {
      const t = performance.now();
      const m = await import('/plsql.js');
      const a = performance.now() - t;
      const e = (x) => {
        const p = m.getParserFromInput(x),
          s = [];
        p.removeErrorListeners();
        p.addErrorListener({
          syntaxError: (_, __, l, ___, y) => s.push([l, y.slice(0, 60)]),
          reportAmbiguity() {},
          reportAttemptingFullContext() {},
          reportContextSensitivity() {},
        });
        p.sql_script();
        return s;
      };
      const r = [
        e('CREATE PROCEDURE p IS\nBEGIN\n  NULL;\nEND;\n'),
        e('CREATE PROCEDURE p IS\nBEGIN\n  NULL\nEND;\n'),
      ];
      return { abrir: Math.round(a), todo: Math.round(performance.now() - t), r };
    });
    await b.close();
    process.exit(fallos);
  });
