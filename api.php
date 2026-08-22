<?php
declare(strict_types=1);

// ---------------------------------------------------------------
// Use this file INSTEAD of api.php if check.php shows
// pdo_sqlite is not available. Rename it to api.php on upload.
// Fill these in from your ByetHost control panel.
// ---------------------------------------------------------------
// Generate a token: openssl rand -base64 32
$TOKEN   = getenv('VAULT_TOKEN') ?: 'BNv+K9lDhEAQHgNVb0LamoGrLK/ixA4pCOkxQUIOFI4=';
$DB_HOST = getenv('VAULT_DB_HOST') ?: 'sql103.byethost7.com';
$DB_NAME = getenv('VAULT_DB_NAME') ?: 'b7_42703033_vault';
$DB_USER = getenv('VAULT_DB_USER') ?: 'b7_42703033';
$DB_PASS = getenv('VAULT_DB_PASS') ?: '554$QNzQ.a@Z7Eb';
// ---------------------------------------------------------------

header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('X-XSS-Protection: 1; mode=block');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('Pragma: no-cache');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");

function fail(int $code, string $msg): never {
    http_response_code($code);
    echo json_encode(['error' => $msg]);
    exit;
}

// Rate limiting - progressive delay on repeated failures
$rateLimitFile = sys_get_temp_dir() . '/vault_rate_' . md5($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$failCount = 0;
if (file_exists($rateLimitFile)) {
    $data = json_decode(file_get_contents($rateLimitFile), true);
    if ($data && time() - ($data['time'] ?? 0) < 3600) {
        $failCount = $data['count'] ?? 0;
    } else {
        $failCount = 0;
    }
}

$sent = $_SERVER['HTTP_X_VAULT_TOKEN'] ?? '';
if (!hash_equals($TOKEN, $sent)) {
    $failCount++;
    file_put_contents($rateLimitFile, json_encode(['count' => $failCount, 'time' => time()]));
    // Progressive delay: 300ms, 600ms, 1.2s, 2.4s... up to 10s max
    $delay = min(300000 * pow(2, $failCount - 1), 10000000);
    usleep((int)$delay);
    fail(401, 'unauthorized');
}
// Reset on successful auth
if (file_exists($rateLimitFile)) {
    @unlink($rateLimitFile);
}

try {
    $pdo = new PDO(
        "mysql:host=$DB_HOST;dbname=$DB_NAME;charset=utf8mb4",
        $DB_USER,
        $DB_PASS,
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]
    );
} catch (PDOException $e) {
    fail(500, 'database unavailable');
}

$pdo->exec('CREATE TABLE IF NOT EXISTS items (
    id         VARCHAR(64) PRIMARY KEY,
    iv         VARCHAR(64) NOT NULL,
    blob_data  TEXT NOT NULL,
    updated_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

$pdo->exec('CREATE TABLE IF NOT EXISTS meta (
    k VARCHAR(64) PRIMARY KEY,
    v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

function metaGet(PDO $pdo, string $k): ?string {
    $s = $pdo->prepare('SELECT v FROM meta WHERE k = ?');
    $s->execute([$k]);
    $v = $s->fetchColumn();
    return $v === false ? null : (string)$v;
}

function metaSet(PDO $pdo, string $k, string $v): void {
    $s = $pdo->prepare('INSERT INTO meta (k, v) VALUES (?, ?)
                        ON DUPLICATE KEY UPDATE v = VALUES(v)');
    $s->execute([$k, $v]);
}

$method = $_SERVER['REQUEST_METHOD'];
$raw    = file_get_contents('php://input') ?: '';
$body   = json_decode($raw, true);
if (!is_array($body)) $body = [];

function need(array $body, string $key): string {
    $v = $body[$key] ?? '';
    if (!is_string($v) || $v === '' || strlen($v) > 200000) {
        fail(400, 'missing or invalid field');
    }
    return $v;
}

try {
    switch ($method) {

        case 'GET':
            $salt = metaGet($pdo, 'salt');
            if ($salt === null) {
                $salt = base64_encode(random_bytes(16));
                metaSet($pdo, 'salt', $salt);
            }
            $rows = $pdo->query('SELECT id, iv, blob_data FROM items')->fetchAll();
            $items = array_map(fn($r) => [
                'id'   => $r['id'],
                'iv'   => $r['iv'],
                'blob' => $r['blob_data'],
            ], $rows);

            echo json_encode([
                'salt'     => $salt,
                'verifier' => [
                    'iv'   => metaGet($pdo, 'verifier_iv'),
                    'blob' => metaGet($pdo, 'verifier_blob'),
                ],
                'items'    => $items,
            ]);
            break;

        case 'POST':
            $action = $body['action'] ?? 'save';

            if ($action === 'set_verifier') {
                if (metaGet($pdo, 'verifier_blob') !== null) {
                    fail(409, 'verifier already set');
                }
                metaSet($pdo, 'verifier_iv',   need($body, 'iv'));
                metaSet($pdo, 'verifier_blob', need($body, 'blob'));
                echo json_encode(['ok' => true]);
                break;
            }

            $s = $pdo->prepare(
                'INSERT INTO items (id, iv, blob_data, updated_at) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE iv         = VALUES(iv),
                                         blob_data  = VALUES(blob_data),
                                         updated_at = VALUES(updated_at)'
            );
            $s->execute([
                need($body, 'id'),
                need($body, 'iv'),
                need($body, 'blob'),
                time(),
            ]);
            echo json_encode(['ok' => true]);
            break;

        case 'DELETE':
            $s = $pdo->prepare('DELETE FROM items WHERE id = ?');
            $s->execute([need($body, 'id')]);
            echo json_encode(['ok' => true]);
            break;

        case 'OPTIONS':
            http_response_code(204);
            break;

        default:
            fail(405, 'method not allowed');
    }
} catch (Throwable $e) {
    fail(500, 'server error');
}
