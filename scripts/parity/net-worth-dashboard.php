<?php
// Golden outputs for the TypeScript ports of Net Worth and the Dashboard, computed by PHP itself (run with PHP 8.3).
// /usr/local/opt/php@8.3/bin/php scripts/parity/net-worth-dashboard.php > src/lib/testing/fixtures/net-worth-dashboard.golden.json
ini_set('serialize_precision', '-1');

const MAX_MONTHS = 360;

// Restated from the old app's DebtPayoffCalculator::calculate over plain arrays
// (Collection -> array, ->sort() -> usort, which is stable in PHP 8). payoff_date is left out: it is time-dependent.
function calculate(array $debts, int $totalMonthlyPaymentCents, string $strategy = 'avalanche', int $lumpSumCents = 0, int $lumpSumMonth = 1): ?array
{
    if (count($debts) === 0 || $totalMonthlyPaymentCents <= 0) {
        return null;
    }

    $working = array_map(fn (array $debt) => [
        'name' => $debt['name'] ?? 'Debt',
        'balance' => (float) $debt['balance'],
        'interest_rate' => (float) $debt['interest_rate'],
        'minimum_payment' => (int) $debt['minimum_payment'],
        'monthly_rate' => ((float) $debt['interest_rate']) / 100 / 12,
    ], $debts);

    usort($working, fn (array $a, array $b) => match ($strategy) {
        'snowball' => $a['balance'] <=> $b['balance'] ?: $b['interest_rate'] <=> $a['interest_rate'],
        default => $b['interest_rate'] <=> $a['interest_rate'] ?: $a['balance'] <=> $b['balance'],
    });

    $totalInterestPaid = 0;
    $months = 0;
    $timeline = [];
    $payoffOrder = [];
    $paidOff = [];

    while ($months < MAX_MONTHS) {
        $totalRemaining = array_sum(array_column($working, 'balance'));
        if ($totalRemaining <= 0) {
            break;
        }

        $months++;

        foreach ($working as &$debt) {
            if ($debt['balance'] <= 0) {
                continue;
            }

            $interest = $debt['balance'] * $debt['monthly_rate'];
            $debt['balance'] += $interest;
            $totalInterestPaid += $interest;
        }
        unset($debt);

        if ($lumpSumCents > 0 && $months === $lumpSumMonth) {
            $remainingLumpSum = $lumpSumCents;
            foreach ($working as &$debt) {
                if ($debt['balance'] <= 0 || $remainingLumpSum <= 0) {
                    continue;
                }

                $extraPayment = min($remainingLumpSum, $debt['balance']);
                $debt['balance'] -= $extraPayment;
                $remainingLumpSum -= $extraPayment;
            }
            unset($debt);
        }

        $activeMinimums = 0;
        foreach ($working as &$debt) {
            if ($debt['balance'] <= 0) {
                continue;
            }

            $activeMinimums += $debt['minimum_payment'];
        }
        unset($debt);

        $surplus = max(0, $totalMonthlyPaymentCents - $activeMinimums);

        foreach ($working as &$debt) {
            if ($debt['balance'] <= 0) {
                continue;
            }

            $payment = min($debt['minimum_payment'], $debt['balance']);
            $debt['balance'] -= $payment;
        }
        unset($debt);

        foreach ($working as &$debt) {
            if ($debt['balance'] <= 0 || $surplus <= 0) {
                continue;
            }

            $extraPayment = min($surplus, $debt['balance']);
            $debt['balance'] -= $extraPayment;
            $surplus -= $extraPayment;
        }
        unset($debt);

        $monthBalances = [];
        foreach ($working as $debt) {
            $monthBalances[$debt['name']] = max(0, (int) round($debt['balance']));
        }

        foreach ($working as $debt) {
            if ($debt['balance'] <= 0 && ! isset($paidOff[$debt['name']])) {
                $paidOff[$debt['name']] = true;
                $payoffOrder[] = ['name' => $debt['name'], 'paid_off_month' => $months];
            }
        }

        $timeline[] = [
            'month' => $months,
            'balances' => $monthBalances,
            'interest' => (int) round($totalInterestPaid),
        ];
    }

    return [
        'months_to_payoff' => $months,
        'total_interest_paid' => (int) round($totalInterestPaid),
        'timeline' => $timeline,
        'payoff_order' => $payoffOrder,
    ];
}

// Net Worth page retirementProjection (reference 2.1) and the Dashboard's inline projection (reference 3.5),
// given the already-derived investment balance, monthly contribution and months to retirement.
function projection(int $investmentBalance, int $monthlyContribution, int $monthsToRetirement, float $expectedReturn, float $withdrawalRate): array
{
    $monthlyRate = pow(1 + ($expectedReturn ?? 0) / 100, 1 / 12) - 1;

    if ($monthlyRate > 0) {
        $growthFactor = pow(1 + $monthlyRate, $monthsToRetirement);
        $projectedCents = (int) round(
            ($investmentBalance * $growthFactor) + ($monthlyContribution * ($growthFactor - 1) / $monthlyRate)
        );
    } else {
        $projectedCents = $investmentBalance + ($monthlyContribution * $monthsToRetirement);
    }

    // Net Worth page
    $safeMonthlyCents = $withdrawalRate
        ? (int) round($projectedCents * ($withdrawalRate / 100) / 12)
        : 0;

    // Dashboard
    $monthlyWithdrawal = $projectedCents && $withdrawalRate ? (int) round($projectedCents * ($withdrawalRate / 100) / 12) : null;

    return ['projected' => $projectedCents, 'safeNetWorth' => $safeMonthlyCents, 'withdrawalDashboard' => $monthlyWithdrawal];
}

// ---- round / numberFormat ----
$values = [0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 0.49999999999999994, 2.4999999999999996, 1.005, 2.675, 1.955, 5.055, -1.005, 1e15 + 0.3, 123456789.125, 0.000123456];
mt_srand(20261211);
for ($n = 0; $n < 300; $n++) {
    $values[] = mt_rand(-10 ** 9, 10 ** 9) / mt_rand(1, 10 ** 4);
}

$round = [];
foreach ($values as $v) {
    foreach ([0, 1, 2] as $places) {
        $round[] = ['in' => (float) $v, 'places' => $places, 'out' => round($v, $places)];
    }
}

$nfValues = array_merge($values, [-0.04, -0.05, 0.05, 0.4259259259, 999.95, 1234.56]);
$numberFormat = [];
foreach ($nfValues as $v) {
    foreach ([0, 1, 2] as $decimals) {
        $numberFormat[] = ['in' => (float) $v, 'decimals' => $decimals, 'out' => number_format($v, $decimals)];
    }
}

// ---- pill ----
$percents = [-12.5, -0.4, -0.5, 0, 0.4, 0.5, 38.3, 57.5, 57.4, 99.5, 100];
for ($n = 0; $n < 100; $n++) {
    $percents[] = mt_rand(-1000, 1500) / 10;
}
$pill = [];
foreach ($percents as $p) {
    $pill[] = ['percent' => (float) $p, 'out' => (string) round($p)];
}

// ---- runway ----
$pairs = [[1500000, 500000], [300000, 500000], [230000, 540000], [1100000, 550000], [600000, 200000], [-50000, 300000], [1000000000, 1]];
for ($n = 0; $n < 200; $n++) {
    $pairs[] = [mt_rand(-100000, 5000000), mt_rand(1, 1000000)];
}
$runway = [];
foreach ($pairs as [$balance, $fixedCosts]) {
    $runway[] = ['balance' => $balance, 'fixedCosts' => $fixedCosts, 'out' => number_format($balance / $fixedCosts, 1)];
}

// ---- projection ----
$projCases = [
    [5000000, 100000, 420, 7.0, 4.0],
    [0, 150000, 420, 0.0, 4.0],
];
for ($n = 0; $n < 300; $n++) {
    $invested = mt_rand(0, 10 ** 9);
    $contribution = mt_rand(0, 10 ** 6);
    $months = 12 * mt_rand(1, 90);
    $ret = mt_rand(0, 300) / 10;
    if (mt_rand(1, 10) === 1) { $ret = 0; }
    $wd = mt_rand(0, 300) / 10;
    if (mt_rand(1, 10) === 1) { $wd = 0; }
    if (mt_rand(1, 10) === 1) { $invested = 0; $contribution = 0; }
    $projCases[] = [$invested, $contribution, $months, (float) $ret, (float) $wd];
}
$projectionOut = [];
foreach ($projCases as [$invested, $contribution, $months, $ret, $wd]) {
    $projectionOut[] = [
        'in' => ['invested' => $invested, 'contribution' => $contribution, 'months' => $months, 'expectedReturn' => $ret, 'withdrawalRate' => $wd],
        'out' => projection($invested, $contribution, $months, $ret, $wd),
    ];
}

// ---- payoff ----
function d(?string $name, int $balance, float $rate, int $min): array
{
    $debt = $name === null ? [] : ['name' => $name];
    return $debt + ['balance' => $balance, 'interest_rate' => $rate, 'minimum_payment' => $min];
}
function pc(string $name, array $debts, int $total, string $strategy = 'avalanche', int $lumpSum = 0, int $lumpSumMonth = 1): array
{
    return ['name' => $name, 'debts' => $debts, 'total' => $total, 'strategy' => $strategy, 'lumpSum' => $lumpSum, 'lumpSumMonth' => $lumpSumMonth];
}

$payoffCases = [
    pc('calculates payoff date for a single debt', [d('Debt', 1000000, 20.0, 50000)], 50000),
    pc('avalanche method pays highest rate first', [d('A', 500000, 25.0, 10000), d('B', 500000, 5.0, 10000)], 60000),
    pc('freed minimum payment rolls into next debt (total 50000)', [d('A', 1000000, 15.0, 20000), d('B', 100000, 10.0, 20000)], 50000),
    pc('freed minimum payment rolls into next debt (total 40000)', [d('A', 1000000, 15.0, 20000), d('B', 100000, 10.0, 20000)], 40000),
    pc('returns null when no debts exist', [], 50000),
    pc('returns null when monthly payment is zero', [d('Debt', 100000, 10.0, 10000)], 0),
    pc('handles zero interest rate debt', [d('Debt', 500000, 0.0, 20000)], 20000),
    pc('snowball method pays smallest balance first (snowball)', [d('Big Loan', 800000, 25.0, 10000), d('Small Loan', 200000, 5.0, 10000)], 60000, 'snowball'),
    pc('snowball method pays smallest balance first (avalanche)', [d('Big Loan', 800000, 25.0, 10000), d('Small Loan', 200000, 5.0, 10000)], 60000, 'avalanche'),
    pc('caps at maximum months to prevent infinite loop', [d('Debt', 100000000, 25.0, 100)], 100),
    pc('returns monthly timeline data', [d('Credit Card', 500000, 20.0, 20000)], 20000),
    pc('returns payoff order tracking', [d('Small Debt', 100000, 10.0, 10000), d('Big Debt', 500000, 15.0, 10000)], 50000),
    pc('timeline balances reach zero at payoff', [d('Loan', 500000, 10.0, 20000)], 20000),
    pc('lump sum payment reduces payoff time (with)', [d('Car Loan', 1000000, 10.0, 20000)], 30000, 'avalanche', 500000, 1),
    pc('lump sum payment reduces payoff time (without)', [d('Car Loan', 1000000, 10.0, 20000)], 30000),
    pc('lump sum applied in correct month', [d('Loan', 1000000, 10.0, 20000)], 20000, 'avalanche', 500000, 3),
    pc('handles debt with zero minimum payment', [d('Interest-Free Loan', 500000, 0.0, 0)], 25000),
    pc('handles debt with zero interest rate and zero minimum payment', [d('Family Loan', 100000, 0.0, 0)], 50000),
    pc('snowball payoff order targets smallest balance first', [d('Large', 1000000, 25.0, 10000), d('Small', 100000, 5.0, 5000), d('Medium', 300000, 15.0, 10000)], 80000, 'snowball'),
    pc('lump sum works with snowball strategy (with)', [d('Big Debt', 800000, 20.0, 10000), d('Small Debt', 200000, 5.0, 10000)], 50000, 'snowball', 300000, 1),
    pc('lump sum works with snowball strategy (without)', [d('Big Debt', 800000, 20.0, 10000), d('Small Debt', 200000, 5.0, 10000)], 50000, 'snowball'),
    pc('returns null when monthly payment is negative', [d('Debt', 100000, 10.0, 10000)], -100),
    pc('debts with same interest rate are both paid off', [d('Loan A', 300000, 15.0, 10000), d('Loan B', 500000, 15.0, 10000)], 50000),
    pc('timeline length matches months to payoff', [d('Loan', 500000, 10.0, 20000)], 20000),
    pc('lump sum larger than total debt pays off immediately', [d('Small Debt', 500000, 10.0, 10000)], 10000, 'avalanche', 5000000, 1),
    pc('single debt has one entry in payoff order', [d('Only Debt', 300000, 12.0, 15000)], 15000),
    pc('dashboard debt card (unnamed debt)', [d(null, 500000, 20.0, 15000)], 50000),
];

mt_srand(20261212);
for ($n = 0; $n < 300; $n++) {
    $count = mt_rand(1, 5);
    $named = mt_rand(1, 4) !== 1;
    $equalPair = mt_rand(1, 10) === 1;
    if ($equalPair && $count < 2) { $count = 2; }
    $repeatName = mt_rand(1, 10) === 1;
    $debts = [];
    for ($i = 0; $i < $count; $i++) {
        $balance = mt_rand(1, 5000000);
        $rate = mt_rand(0, 3000) / 100;
        if (mt_rand(1, 6) === 1) { $rate = 0; }
        $min = mt_rand(100, 50000);
        if (mt_rand(1, 8) === 1) { $min = 0; }
        $name = $named ? 'Debt ' . chr(65 + $i) : null;
        if ($named && $repeatName && $i === 1) { $name = 'Debt A'; }
        $debts[] = d($name, $balance, (float) $rate, $min);
    }
    if ($equalPair) {
        $debts[1]['interest_rate'] = $debts[0]['interest_rate'];
        $debts[1]['balance'] = $debts[0]['balance'];
    }
    $total = max(1, array_sum(array_column($debts, 'minimum_payment')) + mt_rand(-20000, 100000));
    if (mt_rand(1, 10) === 1) { $total = 100; }
    $strategy = ['avalanche', 'snowball', 'other'][mt_rand(0, 2)];
    $lump = 0;
    $lumpMonth = 1;
    if (mt_rand(1, 3) === 1) {
        $lump = mt_rand(1, 2000000);
        $lumpMonth = mt_rand(1, 24);
    }
    $payoffCases[] = pc("random $n", $debts, $total, $strategy, $lump, $lumpMonth);
}

$payoff = [];
foreach ($payoffCases as $c) {
    $result = calculate($c['debts'], $c['total'], $c['strategy'], $c['lumpSum'], $c['lumpSumMonth']);
    $out = null;
    if ($result !== null) {
        $tl = $result['timeline'];
        $len = count($tl);
        $indexes = [];
        foreach ([0, 1, 2, $c['lumpSumMonth'] - 1, $len - 1] as $ix) {
            if ($ix >= 0 && $ix < $len && ! in_array($ix, $indexes, true)) { $indexes[] = $ix; }
        }
        $sample = [];
        foreach ($indexes as $ix) {
            $balances = [];
            foreach ($tl[$ix]['balances'] as $k => $v) { $balances[] = [(string) $k, $v]; }
            $sample[] = ['month' => $tl[$ix]['month'], 'balances' => $balances, 'interest' => $tl[$ix]['interest']];
        }
        $out = [
            'months' => $result['months_to_payoff'],
            'totalInterest' => $result['total_interest_paid'],
            'payoffOrder' => array_map(fn ($o) => ['name' => $o['name'], 'month' => $o['paid_off_month']], $result['payoff_order']),
            'timelineLength' => $len,
            'timelineSample' => $sample,
        ];
    }
    $payoff[] = [
        'name' => $c['name'],
        'in' => ['debts' => $c['debts'], 'total' => $c['total'], 'strategy' => $c['strategy'], 'lumpSum' => $c['lumpSum'], 'lumpSumMonth' => $c['lumpSumMonth']],
        'out' => $out,
    ];
}

echo json_encode(['round' => $round, 'numberFormat' => $numberFormat, 'pill' => $pill, 'runway' => $runway, 'projection' => $projectionOut, 'payoff' => $payoff], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), "\n";
