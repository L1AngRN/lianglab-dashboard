import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { extractAccessToken } from '../src/auth.js';

const BASE_ENV: NodeJS.ProcessEnv = {
  KOMARI_URL: 'https://komari.example.com',
  MAGPIE_URL: 'https://magpie.example.com',
};

test('loadConfig 默认值（数据源地址可选）', () => {
  const cfg = loadConfig({ ...BASE_ENV }, '/tmp/root');
  assert.equal(cfg.port, 8787);
  assert.equal(cfg.host, '127.0.0.1');
  assert.equal(cfg.dbPath, '/tmp/root/server/data/dashboard.db');
  assert.equal(cfg.webDist, '/tmp/root/web/dist');
  assert.equal(cfg.komariUrl, 'https://komari.example.com');
  assert.equal(cfg.magpieUrl, 'https://magpie.example.com');
  assert.equal(cfg.homepageUrl, '');
  assert.equal(cfg.access.enabled, false);
  assert.deepEqual(cfg.email, {
    enabled: false,
    host: '',
    port: 465,
    secure: true,
    user: '',
    pass: '',
    from: '',
    to: [],
    sendHour: 9,
  });
  const none = loadConfig({}, '/tmp/root');
  assert.equal(none.komariUrl, '');
  assert.equal(none.magpieUrl, '');
  const onlyKomari = loadConfig({ KOMARI_URL: 'https://komari.example.com' }, '/tmp/root');
  assert.equal(onlyKomari.komariUrl, 'https://komari.example.com');
  assert.equal(onlyKomari.magpieUrl, '');
  const onlyMagpie = loadConfig({ MAGPIE_URL: 'https://magpie.example.com' }, '/tmp/root');
  assert.equal(onlyMagpie.komariUrl, '');
  assert.equal(onlyMagpie.magpieUrl, 'https://magpie.example.com');
  const blank = loadConfig({ KOMARI_URL: '   ', MAGPIE_URL: '' }, '/tmp/root');
  assert.equal(blank.komariUrl, '');
  assert.equal(blank.magpieUrl, '');
});

test('loadConfig 解析环境变量与校验', () => {
  const cfg = loadConfig(
    {
      PORT: '9000',
      HOST: '127.0.0.1',
      DASHBOARD_DB: '/tmp/test.db',
      WEB_DIST: 'dist-web',
      KOMARI_URL: 'https://k.example.com/',
      MAGPIE_URL: 'http://127.0.0.1:3425/',
      HOMEPAGE_URL: 'https://me.example.com/',
      ACCESS_TEAM_DOMAIN: 'team-name.cloudflareaccess.com',
      ACCESS_AUD: 'aud-tag-123',
    },
    '/tmp/root',
  );
  assert.equal(cfg.port, 9000);
  assert.equal(cfg.dbPath, '/tmp/test.db');
  assert.equal(cfg.webDist, '/tmp/root/dist-web');
  assert.equal(cfg.komariUrl, 'https://k.example.com');
  assert.equal(cfg.magpieUrl, 'http://127.0.0.1:3425');
  assert.equal(cfg.homepageUrl, 'https://me.example.com');
  assert.equal(cfg.access.enabled, true);
  assert.equal(cfg.access.issuer, 'https://team-name.cloudflareaccess.com');
  assert.equal(cfg.access.certsUrl, 'https://team-name.cloudflareaccess.com/cdn-cgi/access/certs');
  assert.equal(cfg.access.aud, 'aud-tag-123');
});

test('loadConfig Access 成对配置校验', () => {
  assert.throws(() => loadConfig({ ...BASE_ENV, ACCESS_TEAM_DOMAIN: 'only-team.cloudflareaccess.com' }, '/tmp'), /同时设置或同时留空/);
  assert.throws(() => loadConfig({ ...BASE_ENV, ACCESS_AUD: 'only-aud' }, '/tmp'), /同时设置或同时留空/);
  assert.equal(loadConfig({ ...BASE_ENV, ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' }, '/tmp').access.enabled, false);
  assert.throws(() => loadConfig({ ...BASE_ENV, PORT: '0' }, '/tmp'), /PORT/);
  assert.throws(() => loadConfig({ ...BASE_ENV, PORT: '70000' }, '/tmp'), /PORT/);
  assert.throws(() => loadConfig({ ...BASE_ENV, KOMARI_URL: 'ftp://x' }, '/tmp'), /KOMARI_URL/);
  assert.throws(() => loadConfig({ ...BASE_ENV, HOMEPAGE_URL: 'javascript:alert(1)' }, '/tmp'), /HOMEPAGE_URL/);
});

test('loadConfig 邮件配置解析与校验', () => {
  const enabled = loadConfig(
    {
      ...BASE_ENV,
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: 'sender@example.com',
      SMTP_PASS: 'secret-pass',
      SMTP_FROM: '',
      MAIL_TO: ' a@example.com, b@example.com; a@example.com ',
      EMAIL_SEND_HOUR: '8',
    },
    '/tmp/root',
  ).email;
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.host, 'smtp.example.com');
  assert.equal(enabled.port, 587);
  assert.equal(enabled.secure, false);
  assert.equal(enabled.from, 'sender@example.com');
  assert.deepEqual(enabled.to, ['a@example.com', 'b@example.com']);
  assert.equal(enabled.sendHour, 8);

  const defaultSecure465 = loadConfig(
    { ...BASE_ENV, SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u@example.com', SMTP_PASS: 'p', MAIL_TO: 'to@example.com' },
    '/tmp/root',
  ).email;
  assert.equal(defaultSecure465.port, 465);
  assert.equal(defaultSecure465.secure, true);

  const defaultStartTls587 = loadConfig(
    {
      ...BASE_ENV,
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'u@example.com',
      SMTP_PASS: 'p',
      MAIL_FROM: 'LiangLab <noreply@example.com>',
      MAIL_TO: 'to@example.com',
    },
    '/tmp/root',
  ).email;
  assert.equal(defaultStartTls587.secure, false);
  assert.equal(defaultStartTls587.from, 'LiangLab <noreply@example.com>');

  const noAuth = loadConfig(
    { ...BASE_ENV, SMTP_HOST: 'localhost', MAIL_FROM: 'noreply@example.com', MAIL_TO: 'to@example.com' },
    '/tmp/root',
  ).email;
  assert.equal(noAuth.enabled, true);
  assert.equal(noAuth.user, '');
  assert.equal(noAuth.pass, '');

  const smtp = { ...BASE_ENV, SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u@example.com', SMTP_PASS: 'p', MAIL_TO: 'to@example.com' };
  assert.throws(() => loadConfig({ ...smtp, SMTP_PASS: '' }, '/tmp'), /SMTP_USER 与 SMTP_PASS/);
  assert.throws(() => loadConfig({ ...BASE_ENV, SMTP_HOST: 'smtp.example.com', MAIL_TO: 'to@example.com' }, '/tmp'), /MAIL_FROM 或 SMTP_USER/);
  assert.throws(() => loadConfig({ ...smtp, MAIL_TO: '' }, '/tmp'), /MAIL_TO/);
  assert.throws(() => loadConfig({ ...smtp, MAIL_TO: 'not-an-email' }, '/tmp'), /MAIL_TO/);
  assert.throws(() => loadConfig({ ...smtp, SMTP_PORT: '0' }, '/tmp'), /SMTP_PORT/);
  assert.throws(() => loadConfig({ ...smtp, SMTP_SECURE: 'maybe' }, '/tmp'), /SMTP_SECURE/);
  assert.throws(() => loadConfig({ ...smtp, SMTP_HOST: 'https://smtp.example.com' }, '/tmp'), /SMTP_HOST/);
  assert.throws(() => loadConfig({ ...smtp, EMAIL_SEND_HOUR: '24' }, '/tmp'), /EMAIL_SEND_HOUR/);
  assert.throws(() => loadConfig({ ...smtp, MAIL_FROM: 'bad-from' }, '/tmp'), /MAIL_FROM/);
});

test('extractAccessToken 优先请求头再 Cookie', () => {
  const h1 = new Headers({ 'Cf-Access-Jwt-Assertion': ' header-token ' });
  assert.equal(extractAccessToken(h1), 'header-token');

  const h2 = new Headers({ cookie: 'foo=1; CF_Authorization=cookie-token; bar=2', 'cf-access-jwt-assertion': 'hdr' });
  assert.equal(extractAccessToken(h2), 'hdr');

  const h3 = new Headers({ cookie: 'foo=1; CF_Authorization="quoted-token"; bar=2' });
  assert.equal(extractAccessToken(h3), 'quoted-token');

  const h4 = new Headers({ cookie: 'foo=1; bar=2' });
  assert.equal(extractAccessToken(h4), null);
  assert.equal(extractAccessToken(new Headers()), null);
});
