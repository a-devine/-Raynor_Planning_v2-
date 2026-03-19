// ═══════════════════════════════════════════════════════
// v5.7 Formula & Logic Test Harness
// Extracts the core logic from v5.7 and runs test cases
// ═══════════════════════════════════════════════════════

let passed = 0, failed = 0, total = 0;

function assert(testName, actual, expected, tolerance) {
    total++;
    const tol = tolerance || 0;
    const match = (typeof expected === 'number') 
        ? Math.abs(actual - expected) <= tol 
        : actual === expected;
    if (match) {
        passed++;
    } else {
        failed++;
        console.log(`  ✗ FAIL: ${testName}`);
        console.log(`    Expected: ${expected}, Got: ${actual}`);
    }
}

// ─── Replicate the core v5.7 logic ───

function calculateTriage(row) {
    const rop = parseFloat(row.rop || 0);
    const totalOH = parseFloat(row.totalOH || 0);
    const available = parseFloat(row.available || 0);
    const openPO = parseFloat(row.openPO || 0);
    const committed = parseFloat(row.committed || 0);
    const avgMonthlyUsage = parseFloat(row.avgMonthlyUsage || 0);
    const annual = parseFloat(row.annual || 0);
    const leadtime = parseInt(row.leadtime || 21);
    const pastDue = row.pastDue || false;
    const stale = row.stale || false;

    const daily = avgMonthlyUsage / 30.4;
    const demandThruLT = daily * leadtime;
    const netAvailable = available + openPO;
    const netCoverage = netAvailable - demandThruLT;
    const daysSupply = daily > 0 ? Math.floor(netAvailable / daily) : 999;

    // Layer 1: Conditions
    const atOrBelowROP  = rop > 1 && available <= rop;
    const negAvail      = available < 0;
    const negNetCov     = netCoverage < 0;
    const insideLTD     = netCoverage >= 0 && netCoverage < demandThruLT;
    const jdeOrderFlag  = false; // not testing this
    const pastDueFlag   = pastDue;
    const lowStockNoROP = rop <= 1 && daily > 0 && daysSupply < leadtime;

    // Layer 2: PO resolution
    const target         = rop + demandThruLT;
    const posWithPO      = available + openPO;
    const poFullyCovers  = openPO > 0 && posWithPO >= target;
    const poPartial      = openPO > 0 && posWithPO > available && !poFullyCovers;
    const recQtyGap      = Math.max(0, Math.round(target - posWithPO));

    const triggers = [];
    if (negAvail)       triggers.push('Neg Available');
    if (negNetCov)      triggers.push('Neg Net Cov');
    if (atOrBelowROP)   triggers.push('Below ROP');
    if (jdeOrderFlag)   triggers.push('JDE Flag');
    if (pastDueFlag)    triggers.push('PO Past Due');
    if (lowStockNoROP)  triggers.push('Low DOS/No ROP');

    let action;

    if (triggers.length > 0) {
        if (negAvail && openPO === 0) {
            action = 'ORDER';
        } else if (negAvail && pastDueFlag) {
            action = recQtyGap > 0 ? 'ORDER' : 'EXPEDITE';
            triggers.push(recQtyGap > 0 ? 'PO late + gap' : 'Expedite PO');
        } else if (negAvail && openPO > 0 && !pastDueFlag) {
            action = poFullyCovers ? 'REVIEW' : 'ORDER';
            triggers.push(poFullyCovers ? 'PO covers gap' : 'PO partial');
        } else if (poFullyCovers && !pastDueFlag) {
            action = 'REVIEW';
            triggers.push('PO covers gap');
        } else if (pastDueFlag && poFullyCovers) {
            action = 'EXPEDITE';
            triggers.push('Expedite PO');
        } else if (pastDueFlag && !poFullyCovers) {
            action = 'ORDER';
            triggers.push('PO late + gap');
        } else if (poPartial && !pastDueFlag) {
            action = 'ORDER';
            triggers.push('PO partial');
        } else {
            action = 'ORDER';
        }
    } else if (insideLTD && openPO === 0) {
        action = 'ORDER';
        triggers.push('Inside LT/No PO');
    } else if (insideLTD && openPO > 0) {
        action = pastDueFlag ? 'EXPEDITE' : 'REVIEW';
        triggers.push(pastDueFlag ? 'Inside LT/PO Late' : 'Inside LT Window');
    } else if (openPO > 0 && stale) {
        action = 'EXPEDITE';
        triggers.push('Stale PO');
    } else {
        action = 'NO_ACTION';
    }

    // Rec Qty
    let recQty = 0;
    if (action === 'ORDER') {
        recQty = Math.max(0, Math.round(rop + demandThruLT - available - openPO));
    }

    // Urgency
    const rawDaysSupply = daily > 0 ? netAvailable / daily : 999;
    const monthsOnHand = avgMonthlyUsage > 0 ? netAvailable / avgMonthlyUsage : 99;
    let urgency;
    if (rawDaysSupply <= 0)       urgency = 100;
    else if (rawDaysSupply >= 90) urgency = 0;
    else                          urgency = Math.round(100 - (rawDaysSupply / 90 * 100));
    if (action === 'ORDER' && openPO === 0 && urgency < 95) urgency = Math.min(100, urgency + 10);
    if (action === 'REVIEW')  urgency = Math.max(0, Math.round(urgency * 0.6));
    if (action === 'EXPEDITE') urgency = Math.max(0, Math.round(urgency * 0.8));

    return {
        action, triggers, recQty, daysSupply: Math.round(rawDaysSupply),
        monthsOnHand: Math.round(monthsOnHand * 10) / 10, urgency,
        daily, demandThruLT: Math.round(demandThruLT), netCoverage: Math.round(netCoverage),
        target: Math.round(target), posWithPO: Math.round(posWithPO)
    };
}

// ═══════════════════════════════════════════════════════
// TEST SUITE 1: Core Calculations
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 1: Core Calculations ═══');

let r = calculateTriage({ avgMonthlyUsage: 304, leadtime: 14 });
assert('Daily from monthly: 304/30.4 = 10', r.daily, 10, 0.01);
assert('DemandThruLT: 10 * 14 = 140', r.demandThruLT, 140);

r = calculateTriage({ avgMonthlyUsage: 608, leadtime: 21, available: 500, openPO: 300 });
assert('Daily: 608/30.4 = 20', r.daily, 20, 0.01);
assert('DemandThruLT: 20 * 21 = 420', r.demandThruLT, 420);
assert('NetCoverage: (500+300) - 420 = 380', r.netCoverage, 380);

r = calculateTriage({ avgMonthlyUsage: 304, available: 500, openPO: 200, leadtime: 14 });
assert('DaysSupply: (500+200)/10 = 70', r.daysSupply, 70);
assert('MonthsOnHand: 700/304 = 2.3', r.monthsOnHand, 2.3, 0.05);

// ═══════════════════════════════════════════════════════
// TEST SUITE 2: Trigger Logic (Layer 1 — Condition Detection)
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 2: Trigger Conditions ═══');

// Below ROP: ROP > 1 AND available <= ROP
r = calculateTriage({ rop: 100, available: 50, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('Below ROP fires', r.triggers.includes('Below ROP'), true);
assert('Below ROP action = ORDER (no PO)', r.action, 'ORDER');

// Below ROP with ROP = 1 should NOT fire
r = calculateTriage({ rop: 1, available: 0, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('ROP=1 does NOT fire Below ROP', r.triggers.includes('Below ROP'), false);

// Negative Available
r = calculateTriage({ available: -50, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('Neg Available fires', r.triggers.includes('Neg Available'), true);
assert('Neg Avail + no PO = ORDER', r.action, 'ORDER');

// Negative Net Coverage
r = calculateTriage({ available: 100, openPO: 50, avgMonthlyUsage: 3040, leadtime: 14 });
// daily=100, LTD=1400, netAvail=150, netCov=150-1400=-1250
assert('Neg Net Cov fires', r.triggers.includes('Neg Net Cov'), true);

// Low DOS / No ROP backstop: ROP ≤ 1, daily > 0, daysSupply < leadtime
r = calculateTriage({ rop: 0, available: 30, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, daysSupply=30/10=3, leadtime=14 → 3 < 14 → fires
assert('Low DOS/No ROP fires', r.triggers.includes('Low DOS/No ROP'), true);

// Low DOS should NOT fire if days supply >= leadtime
r = calculateTriage({ rop: 0, available: 200, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, daysSupply=200/10=20, leadtime=14 → 20 >= 14 → does not fire
assert('Low DOS does NOT fire when sufficient', r.triggers.includes('Low DOS/No ROP'), false);

// Inside LT window + no PO
r = calculateTriage({ rop: 100, available: 500, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, LTD=140, netAvail=500, netCov=500-140=360 >= 0 and < 140? No, 360 > 140
// Need netCov >= 0 AND < demandThruLT. So netCov must be between 0 and 140.
r = calculateTriage({ rop: 50, available: 180, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, LTD=140, netAvail=180, netCov=180-140=40. 40 >= 0 AND 40 < 140 → insideLTD
// But rop=50, avail=180, 180 > 50 → Below ROP does NOT fire. No other triggers.
assert('Inside LT/No PO fires', r.triggers.includes('Inside LT/No PO'), true);
assert('Inside LT/No PO = ORDER', r.action, 'ORDER');

// Inside LT window + PO exists
r = calculateTriage({ rop: 50, available: 180, openPO: 100, avgMonthlyUsage: 304, leadtime: 14 });
// netAvail=280, netCov=280-140=140. 140 >= 0 AND 140 < 140? No! 140 is NOT < 140.
// Need to pick numbers where insideLTD is true WITH PO
r = calculateTriage({ rop: 50, available: 130, openPO: 50, avgMonthlyUsage: 304, leadtime: 14 });
// netAvail=180, netCov=180-140=40. 40 >= 0 AND 40 < 140 → insideLTD
// But rop=50, avail=130, 130 > 50 → no Below ROP. No other triggers. openPO > 0.
assert('Inside LT Window fires (with PO)', r.triggers.includes('Inside LT Window'), true);
assert('Inside LT + PO = REVIEW', r.action, 'REVIEW');

// ═══════════════════════════════════════════════════════
// TEST SUITE 3: PO Resolution (Layer 2)
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 3: PO Resolution Layer ═══');

// Below ROP but PO fully covers target
r = calculateTriage({ rop: 100, available: 50, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14 });
// target = 100 + 140 = 240, posWithPO = 50 + 5000 = 5050 → fully covers
assert('Below ROP + PO covers → REVIEW', r.action, 'REVIEW');
assert('Trigger includes PO covers gap', r.triggers.includes('PO covers gap'), true);
assert('RecQty = 0 for REVIEW', r.recQty, 0);

// Below ROP, PO partial (helps but doesn't fully cover)
r = calculateTriage({ rop: 100, available: 50, openPO: 100, avgMonthlyUsage: 304, leadtime: 14 });
// target = 240, posWithPO = 150 → partial
assert('Below ROP + PO partial → ORDER', r.action, 'ORDER');
assert('Trigger includes PO partial', r.triggers.includes('PO partial'), true);
assert('RecQty = 240 - 150 = 90', r.recQty, 90);

// Below ROP, no PO at all
r = calculateTriage({ rop: 100, available: 50, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// target = 240, posWithPO = 50
assert('Below ROP + no PO → ORDER', r.action, 'ORDER');
assert('RecQty = 240 - 50 = 190', r.recQty, 190);

// Negative available + PO covers + on time
r = calculateTriage({ rop: 50, available: -100, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14, pastDue: false });
// target = 50+140 = 190, posWithPO = -100+5000 = 4900 → fully covers
assert('Neg Avail + PO covers + on time → REVIEW', r.action, 'REVIEW');

// Negative available + PO covers + PAST DUE
r = calculateTriage({ rop: 50, available: -100, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14, pastDue: true });
// negAvail=true, pastDue=true, recQtyGap = max(0, 190-4900) = 0 → EXPEDITE
assert('Neg Avail + PO covers + past due → EXPEDITE', r.action, 'EXPEDITE');

// Negative available + PO late + gap remains
r = calculateTriage({ rop: 50, available: -100, openPO: 100, avgMonthlyUsage: 304, leadtime: 14, pastDue: true });
// target=190, posWithPO=0, recQtyGap=190 → ORDER
assert('Neg Avail + PO late + gap → ORDER', r.action, 'ORDER');

// PO past due but would fully cover if it arrived
r = calculateTriage({ rop: 100, available: 50, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14, pastDue: true });
// triggers: Below ROP, PO Past Due. poFullyCovers=true, pastDueFlag=true
assert('Below ROP + PO past due + covers → EXPEDITE', r.action, 'EXPEDITE');

// ═══════════════════════════════════════════════════════
// TEST SUITE 4: Rec Qty Formula
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 4: Rec Qty Formula ═══');

// Basic: MAX(0, ROP + LTD - Available - OpenPO)
r = calculateTriage({ rop: 100, available: 50, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// RecQty = MAX(0, 100 + 140 - 50 - 0) = 190
assert('RecQty basic: 100+140-50-0 = 190', r.recQty, 190);

r = calculateTriage({ rop: 200, available: 100, openPO: 50, avgMonthlyUsage: 608, leadtime: 21 });
// daily=20, LTD=420, RecQty = MAX(0, 200+420-100-50) = 470
assert('RecQty: 200+420-100-50 = 470', r.recQty, 470);

// RecQty should be 0 when REVIEW (PO covers)
r = calculateTriage({ rop: 100, available: 50, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14 });
assert('RecQty = 0 when REVIEW', r.recQty, 0);

// RecQty should be 0 when NO_ACTION
r = calculateTriage({ rop: 100, available: 5000, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('RecQty = 0 when NO_ACTION', r.recQty, 0);

// RecQty never negative
r = calculateTriage({ rop: 10, available: 500, openPO: 200, avgMonthlyUsage: 30.4, leadtime: 7 });
// daily=1, LTD=7, target=17, pos=700. But this will be NO_ACTION so recQty=0
assert('RecQty never negative', r.recQty >= 0, true);

// ═══════════════════════════════════════════════════════
// TEST SUITE 5: Urgency / Priority
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 5: Urgency (Days-Based Priority) ═══');

// 0 days supply → urgency 100
r = calculateTriage({ rop: 100, available: 0, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('0 days supply → urgency 100', r.urgency, 100);

// Negative days supply → urgency 100
r = calculateTriage({ rop: 100, available: -200, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('Negative days supply → urgency 100', r.urgency, 100);

// 90+ days supply, no action → urgency 0
r = calculateTriage({ available: 5000, openPO: 0, avgMonthlyUsage: 304, leadtime: 14, rop: 10 });
// daily=10, daysSupply=500. NO_ACTION, but urgency calc still runs
// Actually this is NO_ACTION so urgency doesn't get modified
assert('90+ days → urgency 0', r.urgency, 0);

// 45 days → urgency ~50
r = calculateTriage({ rop: 100, available: 50, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, netAvail=50, daysSupply=5 → urgency = 100-(5/90*100) = ~94
// Plus ORDER + no PO boost (+10, capped at 100)
assert('5 days supply → high urgency', r.urgency >= 90, true);

// REVIEW items get 0.6× modifier
r = calculateTriage({ rop: 100, available: 50, openPO: 5000, avgMonthlyUsage: 304, leadtime: 14 });
// netAvail=5050, rawDays=505 → base urgency=0 → *0.6 = 0
assert('REVIEW urgency is dampened', r.urgency <= 30, true);

// ═══════════════════════════════════════════════════════
// TEST SUITE 6: Edge Cases
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 6: Edge Cases ═══');

// Zero demand item
r = calculateTriage({ rop: 0, available: 100, openPO: 0, avgMonthlyUsage: 0, leadtime: 14 });
assert('Zero demand → NO_ACTION', r.action, 'NO_ACTION');
assert('Zero demand → daysSupply 999', r.daysSupply, 999);
assert('Zero demand → recQty 0', r.recQty, 0);

// New item: no history, no demand, no ROP
r = calculateTriage({ rop: 0, available: 0, openPO: 0, avgMonthlyUsage: 0, leadtime: 21 });
assert('New empty item → NO_ACTION', r.action, 'NO_ACTION');

// Very high demand, very low stock
r = calculateTriage({ rop: 5000, available: 10, openPO: 0, avgMonthlyUsage: 30400, leadtime: 7 });
// daily=1000, LTD=7000, target=12000
assert('High demand emergency → ORDER', r.action, 'ORDER');
assert('High demand urgency = 100', r.urgency, 100);

// ROP = 1 with active demand (unmaintained ROP backstop)
r = calculateTriage({ rop: 1, available: 30, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
// daily=10, daysSupply=3, 3 < 14 → Low DOS fires
assert('ROP=1 + demand → Low DOS fires', r.triggers.includes('Low DOS/No ROP'), true);
assert('ROP=1 + demand → ORDER', r.action, 'ORDER');

// Stale PO detection
r = calculateTriage({ rop: 100, available: 5000, openPO: 500, avgMonthlyUsage: 304, leadtime: 14, stale: true });
assert('Stale PO → EXPEDITE', r.action, 'EXPEDITE');

// All triggers should NOT fire if stock is plentiful
r = calculateTriage({ rop: 100, available: 5000, openPO: 0, avgMonthlyUsage: 304, leadtime: 14 });
assert('Plentiful stock → NO_ACTION', r.action, 'NO_ACTION');
assert('Plentiful stock → 0 triggers', r.triggers.length, 0);
assert('Plentiful stock → recQty 0', r.recQty, 0);

// ═══════════════════════════════════════════════════════
// TEST SUITE 7: Real-World Scenarios
// ═══════════════════════════════════════════════════════
console.log('\n═══ TEST SUITE 7: Real-World Scenarios ═══');

// Canimex bracket: moderate demand, below ROP, PO in transit
r = calculateTriage({ rop: 500, available: 200, openPO: 3000, avgMonthlyUsage: 1500, leadtime: 21 });
// daily=49.3, LTD=1036, target=1536, posWithPO=3200 → fully covers
assert('Canimex bracket w/ PO → REVIEW', r.action, 'REVIEW');
assert('Canimex bracket recQty = 0', r.recQty, 0);

// Same item but PO is past due
r = calculateTriage({ rop: 500, available: 200, openPO: 3000, avgMonthlyUsage: 1500, leadtime: 21, pastDue: true });
assert('Canimex bracket PO late → EXPEDITE', r.action, 'EXPEDITE');

// Slow mover: 5 units/month, ROP=2, 0 available, 0 on PO
r = calculateTriage({ rop: 2, available: 0, openPO: 0, avgMonthlyUsage: 5, leadtime: 30 });
// daily=0.164, LTD=4.93, target=6.93, recQty=7
assert('Slow mover order → ORDER', r.action, 'ORDER');
assert('Slow mover recQty ≈ 7', r.recQty, 7, 1);

// Excess item: 50 units/month demand but 10,000 on hand
r = calculateTriage({ rop: 100, available: 10000, openPO: 0, avgMonthlyUsage: 50, leadtime: 14 });
assert('Excess item → NO_ACTION', r.action, 'NO_ACTION');

// ═══════════════════════════════════════════════════════
// RESULTS
// ═══════════════════════════════════════════════════════
console.log('\n═══════════════════════════════════════');
console.log(`RESULTS: ${passed}/${total} passed, ${failed} failed`);
if (failed === 0) console.log('✅ ALL TESTS PASSED');
else console.log('❌ SOME TESTS FAILED');
console.log('═══════════════════════════════════════\n');

process.exit(failed > 0 ? 1 : 0);
