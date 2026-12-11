<?php
// Golden outputs for the TypeScript ports, computed by PHP itself (run with PHP 8.3).
// php scripts/parity/spending-plans.php > src/lib/spending/fixtures/spending-plans.golden.json
ini_set('serialize_precision', '-1');

function format_cents(int $cents, int $decimals = 0): string { return number_format($cents / 100, $decimals); }
function sanitize_money_input(string $value): string { return str_replace([',', '$', ' '], '', $value); }

function items_total(array $p, string $c): int {
    return (int) array_sum(array_column(array_filter($p['items'], fn ($i) => $i['category'] === $c), 'amount'));
}
function misc(array $p): int {
    if ($p['fixed_costs_misc_percent'] === 0) { return 0; }
    return (int) round(items_total($p, 'fixed_costs') * $p['fixed_costs_misc_percent'] / 100);
}
function planned_total(array $p): int { return (int) array_sum(array_column($p['items'], 'amount')) + misc($p); }
function category_total(array $p, string $c): int {
    if ($c === 'guilt_free') { return $p['monthly_income'] - planned_total($p); }
    $t = items_total($p, $c);
    return $c === 'fixed_costs' ? $t + misc($p) : $t;
}
function category_percent(array $p, string $c): float {
    if ($p['monthly_income'] === 0) { return 0; }
    return round((category_total($p, $c) / $p['monthly_income']) * 100, 1);
}
const IDEAL = ['fixed_costs' => [50, 60], 'investments' => [10, 10], 'savings' => [5, 10], 'guilt_free' => [20, 35], 'ignored' => null];
function is_within_ideal(string $c, float $pct, bool $gf = false): bool {
    $range = IDEAL[$c];
    if ($range === null) { return false; }
    [$min, $max] = $range;
    if ($c === 'fixed_costs') { return $pct <= $max; }
    if ($gf && ($c === 'investments' || $c === 'savings')) { return $pct >= $min; }
    return $pct >= $min && $pct <= $max;
}

// ---- cases ----
const KEYS = ['fixed_costs', 'investments', 'savings', 'guilt_free'];
const ALL = ['fixed_costs', 'investments', 'savings', 'guilt_free', 'ignored'];

$formatCents = [];
$cents = [];
for ($c = -300; $c <= 300; $c++) { $cents[] = $c; }
foreach ([0, 50000, 1234500, 12345, 9999, 1, -50000, 100000000, 123456789, -987654321] as $c) { $cents[] = $c; }
foreach ($cents as $c) {
    foreach ([0, 1, 2] as $d) {
        $formatCents[] = ['cents' => $c, 'decimals' => $d, 'out' => format_cents($c, $d)];
    }
}

$money = [];
foreach (['5000.00','19.99','0.285','1.005','2.675','8.345','0.145','1.115','0.014','0.005','-0.005','.5','5.','1e3','+5','1500.5','$1,234.56',' 1500 ','1,5','4.355','1234567.89','99999.995','abc','(500)','€5','5k','','1e','-','.','1.2.3',"5\t"] as $in) {
    $s = sanitize_money_input($in);
    $num = is_numeric($s);
    $money[] = ['in' => $in, 'sanitized' => $s, 'numeric' => $num, 'cents' => $num ? (int) round($s * 100) : null];
}

function mk(string $name, int $income, int $misc, array $items): array {
    return ['name' => $name, 'plan' => [
        'monthly_income' => $income,
        'fixed_costs_misc_percent' => $misc,
        'items' => array_map(fn ($i) => ['category' => $i[0], 'amount' => $i[1]], $items),
    ]];
}

$cases = [
    mk('calc: category total', 500000, 15, [['fixed_costs', 100000], ['fixed_costs', 50000]]),
    mk('calc: category percent', 500000, 15, [['fixed_costs', 250000]]),
    mk('calc: percent zero when income zero', 0, 15, [['fixed_costs', 250000]]),
    mk('calc: guilt free auto-calculated', 500000, 15, [['fixed_costs', 250000], ['investments', 50000], ['savings', 50000]]),
    mk('calc: planned total', 500000, 15, [['fixed_costs', 300000]]),
    mk('calc: zero misc excludes buffer', 500000, 0, [['fixed_costs', 200000]]),
    mk('edge: income zero with items', 0, 15, [['fixed_costs', 100000], ['investments', 20000], ['savings', 5000]]),
    mk('edge: misc 0', 500000, 0, [['fixed_costs', 123457], ['investments', 50000]]),
    mk('edge: misc 30', 500000, 30, [['fixed_costs', 123457], ['savings', 25000]]),
    mk('edge: misc 100', 500000, 100, [['fixed_costs', 123457], ['savings', 25000]]),
    mk('edge: over-planned', 300000, 15, [['fixed_costs', 250000], ['investments', 100000], ['savings', 50000]]),
    mk('edge: guilt_free item', 500000, 15, [['fixed_costs', 200000], ['guilt_free', 80000]]),
    mk('edge: ignored item', 500000, 15, [['fixed_costs', 200000], ['ignored', 70000], ['investments', 50000]]),
    mk('edge: guilt_free and ignored items', 500000, 15, [['guilt_free', 10000], ['ignored', 20000], ['savings', 30000]]),
    mk('edge: no items', 500000, 15, []),
    mk('half: 57.25 -> 57.3', 800000, 0, [['fixed_costs', 458000]]),
    mk('half: 0.00025 -> 0', 400000, 0, [['fixed_costs', 1]]),
    mk('half: misc 1851.75 -> 1852', 500000, 15, [['fixed_costs', 10000], ['fixed_costs', 2345]]),
];

mt_srand(20261209);
for ($n = 0; $n < 300; $n++) {
    $income = mt_rand(0, 2000000);
    if (mt_rand(1, 20) === 1) { $income = 0; }
    $m = mt_rand(0, 30);
    if (mt_rand(1, 20) === 1) { $m = 100; }
    $items = [];
    $count = mt_rand(0, 8);
    for ($i = 0; $i < $count; $i++) {
        $items[] = [ALL[mt_rand(0, 4)], mt_rand(0, 500000)];
    }
    $cases[] = mk("random $n", $income, $m, $items);
}

$plans = [];
foreach ($cases as $case) {
    $p = $case['plan'];
    $totals = []; $percents = []; $text = []; $healthy = [];
    foreach (KEYS as $k) {
        $totals[$k] = category_total($p, $k);
        $percents[$k] = category_percent($p, $k);
        $text[$k] = (string) $percents[$k];
    }
    $gf = is_within_ideal('guilt_free', $percents['guilt_free']);
    foreach (KEYS as $k) { $healthy[$k] = is_within_ideal($k, $percents[$k], $gf); }
    $case['out'] = ['misc' => misc($p), 'planned' => planned_total($p), 'totals' => $totals, 'percents' => $percents, 'percentText' => $text, 'healthy' => $healthy];
    $plans[] = $case;
}

$ideal = [];
foreach (ALL as $c) {
    foreach ([-5, 0, 3, 4.9, 5, 7.5, 9.9, 10, 10.1, 15, 19.9, 20, 25, 35, 35.1, 40, 49.9, 50, 55, 60, 60.1, 65] as $pct) {
        foreach ([false, true] as $gf) {
            $ideal[] = ['category' => $c, 'percent' => (float) $pct, 'gfHealthy' => $gf, 'out' => is_within_ideal($c, (float) $pct, $gf)];
        }
    }
}

echo json_encode(['formatCents' => $formatCents, 'money' => $money, 'plans' => $plans, 'ideal' => $ideal], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), "\n";
