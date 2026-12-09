import { describe, expect, it } from 'vitest';
import { EMPTY_PLAN_FORM, planFormFields, validateItem, validatePlanForm, type PlanFormFields } from './planForm';

const fields = (over: Partial<PlanFormFields> = {}) => ({ ...EMPTY_PLAN_FORM, name: 'My Plan', monthlyIncome: '5000.00', ...over });

describe('plan form validation', () => {
  it('returns cents for a valid form', () => {
    expect(validatePlanForm(fields({ grossMonthlyIncome: '$7,000.00', preTaxInvestments: '500.00', fixedCostsMiscPercent: '10' })))
      .toEqual({ ok: true, values: { name: 'My Plan', monthlyIncome: 500000, grossMonthlyIncome: 700000, preTaxInvestments: 50000, fixedCostsMiscPercent: 10 } });
  });
  it('blank gross and pre-tax become zero', () => {
    expect(validatePlanForm(fields())).toMatchObject({ ok: true, values: { grossMonthlyIncome: 0, preTaxInvestments: 0, fixedCostsMiscPercent: 15 } });
  });
  it.each([
    [{ name: '  ' }, 'name', 'Enter a name for the plan.'],
    [{ name: 'x'.repeat(256) }, 'name', 'Keep the name to 255 characters or fewer.'],
    [{ monthlyIncome: '' }, 'monthlyIncome', 'Enter your monthly take-home.'],
    [{ monthlyIncome: '0' }, 'monthlyIncome', 'Take-home must be at least $0.01.'],
    [{ monthlyIncome: '0.005' }, 'monthlyIncome', 'Take-home must be at least $0.01.'],
    [{ monthlyIncome: 'abc' }, 'monthlyIncome', 'Enter an amount, like 5,000.00.'],
    [{ grossMonthlyIncome: '-1000.00' }, 'grossMonthlyIncome', "This can't be negative."],
    [{ preTaxInvestments: '-500.00' }, 'preTaxInvestments', "This can't be negative."],
    [{ grossMonthlyIncome: 'abc' }, 'grossMonthlyIncome', 'Enter an amount, like 500.00.'],
    [{ fixedCostsMiscPercent: '31' }, 'fixedCostsMiscPercent', 'Use a number from 0 to 30.'],
    [{ fixedCostsMiscPercent: '100' }, 'fixedCostsMiscPercent', 'Use a number from 0 to 30.'],
    [{ fixedCostsMiscPercent: '15.0' }, 'fixedCostsMiscPercent', 'Use a whole number.'],
    [{ fixedCostsMiscPercent: '' }, 'fixedCostsMiscPercent', 'Enter a percentage.'],
  ])('rejects %o', (over, field, message) => {
    expect(validatePlanForm(fields(over))).toEqual({ ok: false, errors: { [field]: message } });
  });
  it('counts characters, not UTF-16 units', () => {
    expect(validatePlanForm(fields({ name: '😀'.repeat(255) })).ok).toBe(true);
  });
  it('accepts zero misc percent', () => {
    expect(validatePlanForm(fields({ fixedCostsMiscPercent: '0' }))).toMatchObject({ ok: true, values: { fixedCostsMiscPercent: 0 } });
  });
  it('pre-fills the edit form like the old app', () => {
    expect(planFormFields({ id: 1, name: 'P', monthlyIncome: 150050, grossMonthlyIncome: 0, preTaxInvestments: 7500, fixedCostsMiscPercent: 15, isCurrent: true, items: [] }))
      .toEqual({ name: 'P', monthlyIncome: '1500.5', grossMonthlyIncome: '', preTaxInvestments: '75', fixedCostsMiscPercent: '15' });
  });
});

describe('item validation', () => {
  it('validates an item', () => {
    expect(validateItem({ name: ' Rent ', amount: '1,500.00' })).toEqual({ ok: true, values: { name: 'Rent', amount: 150000 } });
    expect(validateItem({ name: '', amount: '0' })).toEqual({ ok: false, errors: { name: 'Enter a name.', amount: 'Amount must be at least $0.01.' } });
    expect(validateItem({ name: 'X', amount: '' })).toEqual({ ok: false, errors: { amount: 'Enter an amount.' } });
    expect(validateItem({ name: 'X', amount: '5k' })).toEqual({ ok: false, errors: { amount: 'Enter an amount, like 150.00.' } });
    expect(validateItem({ name: 'x'.repeat(256), amount: '1' })).toEqual({ ok: false, errors: { name: 'Keep the name to 255 characters or fewer.' } });
  });
});
