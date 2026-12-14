<?php
// Golden outputs for the TypeScript CSV importer, computed by PHP itself (run with PHP 8.3).
// Restates CsvExpenseImporter::parse from the old app (source commit 1085625) without the
// database: no stored references, no matching, no category lookup. Carbon::parse is stood in for
// by new DateTime() in UTC. Non-finite floats are written as the strings "INF", "-INF" and "NAN".
// php scripts/parity/expenses-csv.php src/lib/expenses/fixtures > src/lib/expenses/fixtures/expenses-csv.golden.json
ini_set('serialize_precision', '-1');
date_default_timezone_set('UTC');

function detect_column(array $headers, array $candidates): ?int
{
    foreach ($candidates as $candidate) {
        $index = array_search($candidate, $headers);
        if ($index !== false) {
            return $index;
        }
    }

    return null;
}

function finite(float|int $f): float|int|string
{
    if (is_float($f) && is_nan($f)) { return 'NAN'; }
    if (is_float($f) && is_infinite($f)) { return $f > 0 ? 'INF' : '-INF'; }

    return $f;
}

function parse_file(string $filePath): array
{
    $handle = fopen($filePath, 'r');
    $headers = fgetcsv($handle);
    if (! $headers) {
        fclose($handle);

        return ['feedback' => 'The file appears to be empty.', 'columns' => null, 'passedFilters' => 0, 'rows' => []];
    }

    $headers = array_map(fn ($h) => strtolower(trim($h)), $headers);

    $dateCol = detect_column($headers, ['date', 'transaction date', 'posted date', 'posting date', 'post date']);
    $merchantCol = detect_column($headers, ['description', 'merchant', 'name', 'memo', 'payee', 'transaction']);
    $amountCol = detect_column($headers, ['amount', 'debit', 'total', 'charge']);
    $refCol = detect_column($headers, ['reference number', 'transaction id', 'reference', 'ref']);
    $statusCol = detect_column($headers, ['status']);

    if ($dateCol === null || $merchantCol === null || $amountCol === null) {
        fclose($handle);

        return ['feedback' => 'Could not detect Date, Description, or Amount columns in this file.', 'columns' => null, 'passedFilters' => 0, 'rows' => []];
    }

    $requiredColCount = max($dateCol, $merchantCol, $amountCol);

    $rawRows = [];
    $hasNegativeAmounts = false;

    while (($row = fgetcsv($handle)) !== false) {
        if (count($row) <= $requiredColCount) {
            continue;
        }

        if ($statusCol !== null && isset($row[$statusCol])) {
            if (strtolower(trim($row[$statusCol])) !== 'cleared') {
                continue;
            }
        }

        $rawAmount = (float) str_replace([',', '$', ' '], '', $row[$amountCol]);

        if ($rawAmount < 0) {
            $hasNegativeAmounts = true;
        }

        $rawRows[] = [
            'rawAmount' => $rawAmount,
            'merchant' => trim($row[$merchantCol]),
            'dateStr' => trim($row[$dateCol]),
            'bankRef' => ($refCol !== null && isset($row[$refCol])) ? trim($row[$refCol]) : null,
            'csvRow' => $row,
        ];
    }

    fclose($handle);

    $lineOccurrences = [];
    $rows = [];

    foreach ($rawRows as $raw) {
        if ($hasNegativeAmounts && $raw['rawAmount'] > 0) {
            continue;
        }

        $amount = abs($raw['rawAmount']);

        if ($amount <= 0) {
            continue;
        }

        $amountCents = (int) round($amount * 100);

        try {
            $date = (new DateTime($raw['dateStr']))->format('Y-m-d');
        } catch (\Exception $e) {
            continue;
        }

        $bankRef = $raw['bankRef'];
        if ($bankRef) {
            $referenceNumber = $bankRef;
        } else {
            $lineKey = implode('|', $raw['csvRow']);
            $lineOccurrences[$lineKey] = ($lineOccurrences[$lineKey] ?? 0) + 1;
            $referenceNumber = hash('xxh128', $lineKey.'|'.$lineOccurrences[$lineKey]);
        }

        $rows[] = ['date' => $date, 'merchant' => $raw['merchant'], 'cents' => $amountCents, 'referenceNumber' => $referenceNumber];
    }

    return [
        'feedback' => null,
        'columns' => ['date' => $dateCol, 'merchant' => $merchantCol, 'amount' => $amountCol, 'reference' => $refCol, 'status' => $statusCol],
        'passedFilters' => count($rawRows),
        'rows' => $rows,
    ];
}

$floatInputs = ['', '0', '0.00', '12', '5.50', '-5.50', '1500.99', '-105.52000', '1e3', '1E-2', '.5', '-.5', '+5', '5.', '12abc', 'abc', '(12.00)', '12.00CR', '1.2.3', '--5', '0x1A', '1e', 'e5', '-', '.', 'INF', 'NAN', '9999999999999999999', '1e308', '1e309', '0.1', '0.7'];
$centsInputs = array_merge($floatInputs, ['1.005', '2.675', '0.125', '0.005', '0.004', '1.955', '12.34000', '-0.015']);

$out = ['floatCast' => [], 'cents' => [], 'files' => []];
foreach ($floatInputs as $in) {
    $out['floatCast'][] = ['in' => $in, 'out' => finite((float) $in)];
}
foreach ($centsInputs as $in) {
    $out['cents'][] = ['in' => $in, 'out' => finite((int) round(abs((float) $in) * 100))];
}

$folder = rtrim($argv[1] ?? '.', '/');
$paths = array_merge(glob($folder.'/*.csv') ?: [], glob($folder.'/*.CSV') ?: [], glob($folder.'/*.txt') ?: []);
$paths = array_values(array_unique($paths));
sort($paths);
foreach ($paths as $path) {
    $out['files'][basename($path)] = parse_file($path);
}

echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
