const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const klasor = __dirname;
const veritabani = new DatabaseSync(
  path.join(klasor, 'scores.db')
);

veritabani.exec(`
  CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    score INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);
const mevcutSutunlar = veritabani.prepare(
  'PRAGMA table_info(scores)'
).all();

if (!mevcutSutunlar.some(function(sutun) {
  return sutun.name === 'category';
})) {
  veritabani.exec(
    "ALTER TABLE scores ADD COLUMN category TEXT NOT NULL DEFAULT 'Genel'"
  );
}

if (!mevcutSutunlar.some(function(sutun) {
  return sutun.name === 'duration_seconds';
})) {
  veritabani.exec(
    'ALTER TABLE scores ADD COLUMN duration_seconds INTEGER NOT NULL DEFAULT 0'
  );
}

if (!mevcutSutunlar.some(function(sutun) {
  return sutun.name === 'player_group';
})) {
  veritabani.exec(
    "ALTER TABLE scores ADD COLUMN player_group TEXT NOT NULL DEFAULT 'unknown'"
  );
}

function gecerliGrup(grup) {
  return grup === 'okuloncesi' || grup === 'ilkokul';
}

const puanEkle = veritabani.prepare(
  'INSERT INTO scores (name, score, category, duration_seconds, player_group) VALUES (?, ?, ?, ?, ?)'
);

const puanlariGetir = veritabani.prepare(`
  SELECT name, score, durationSeconds
  FROM (
    SELECT name, score, duration_seconds AS durationSeconds,
      ROW_NUMBER() OVER (
        PARTITION BY name
        ORDER BY duration_seconds ASC, score DESC, id DESC
      ) AS sira
    FROM scores
    WHERE category = ? AND player_group = ?
  )
  WHERE sira = 1
  ORDER BY durationSeconds ASC, score DESC, name ASC
  LIMIT 10
`);

function jsonGonder(res, kod, veri) {
  res.writeHead(kod, {
    'Content-Type': 'application/json; charset=utf-8'
  });

  res.end(JSON.stringify(veri));
}

const sunucu = http.createServer(function(req, res) {
  const adres = new URL(req.url, 'http://localhost');
  const yol = adres.pathname;
  if (req.method === 'GET' && yol === '/api/scores') {
  const kategori = adres.searchParams.get('category');
  const grup = adres.searchParams.get('group');

  if (!kategori || !gecerliGrup(grup)) {
    jsonGonder(res, 400, { error: 'Kategori gönderilmedi.' });
    return;
  }

  jsonGonder(res, 200, puanlariGetir.all(kategori, grup));
  return;
}

  if (req.method === 'POST' && yol === '/api/scores') {
    let govde = '';

    req.on('data', function(parca) {
      govde += parca;
    });

    req.on('end', function() {
      try {
        const bilgi = JSON.parse(govde);
        const ad = String(bilgi.name || '').trim();
        const puan = bilgi.score;
        const kategori = String(bilgi.category || '').trim();
        const sure = bilgi.durationSeconds;
        const grup = bilgi.group;
       if (
  ad.length === 0 ||
  ad.length > 30 ||
  !Number.isInteger(puan) ||
  puan < 0 ||
  kategori.length === 0 ||
  !gecerliGrup(grup) ||
  !Number.isInteger(sure) ||
  sure < 0
) {
          jsonGonder(res, 400, {
            error: 'Oyuncu adı veya puan uygun değil.'
          });
          return;
        }

        puanEkle.run(ad, puan, kategori, sure, grup);

        jsonGonder(res, 201, {
          ok: true,
          message: 'Puan kaydedildi.'
        });
      } catch (hata) {
        jsonGonder(res, 400, {
          error: 'Gönderilen bilgi okunamadı.'
        });
      }
    });

    return;
  }

  if (req.method !== 'GET') {
    res.writeHead(405);
    res.end('Bu istek desteklenmiyor.');
    return;
  }

  let dosyaYolu =
    yol === '/'
      ? path.join(klasor, 'index.html')
      : path.resolve(klasor, '.' + decodeURIComponent(yol));

  const goreliYol = path.relative(klasor, dosyaYolu);

  if (
    goreliYol.startsWith('..') ||
    path.isAbsolute(goreliYol)
  ) {
    res.writeHead(403);
    res.end('Bu dosyaya erişilemiyor.');
    return;
  }

  const uzanti = path.extname(dosyaYolu).toLowerCase();

  const turler = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.mp4': 'video/mp4',
    '.ico': 'image/x-icon'
  };

  fs.readFile(dosyaYolu, function(hata, icerik) {
    if (hata) {
      res.writeHead(404);
      res.end('Dosya bulunamadı.');
      return;
    }

    res.writeHead(200, {
      'Content-Type': turler[uzanti] || 'application/octet-stream'
    });

    res.end(icerik);
  });
});

sunucu.listen(3000, '127.0.0.1', function() {
  console.log('Sihirli Kartlar yerel sunucuda hazır.');
  console.log('Tarayıcıda http://localhost:3000 adresini aç.');
});