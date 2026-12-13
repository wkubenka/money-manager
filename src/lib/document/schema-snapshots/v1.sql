-- Schema version 1: what MIGRATIONS[0..0] build, frozen by schemaSnapshots.test.ts.
-- Released: never edit a released step or this file. A schema change is a new MIGRATIONS step and a new snapshot.

CREATE INDEX expenses_expense_account_id_index ON expenses(expense_account_id);
CREATE INDEX expenses_expense_account_id_reference_number_index ON expenses(expense_account_id,reference_number);
CREATE INDEX spending_plan_items_spending_plan_id_index ON spending_plan_items(spending_plan_id);
CREATE TABLE debt_scenarios(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,strategy TEXT NOT NULL DEFAULT 'avalanche',extra_payment_cents INTEGER NOT NULL DEFAULT 0,lump_sum_cents INTEGER NOT NULL DEFAULT 0,lump_sum_month INTEGER NOT NULL DEFAULT 1,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE document_meta(id INTEGER PRIMARY KEY CHECK(id = 1),save_counter INTEGER NOT NULL DEFAULT 0,last_saved_by TEXT,last_saved_at TEXT);
CREATE TABLE expense_accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE expenses(id INTEGER PRIMARY KEY AUTOINCREMENT,expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id)ON DELETE CASCADE,merchant TEXT NOT NULL,amount INTEGER NOT NULL,category TEXT,date TEXT NOT NULL,is_imported INTEGER NOT NULL DEFAULT 0,reference_number TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE net_worth_accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,category TEXT NOT NULL,name TEXT NOT NULL,balance INTEGER NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_emergency_fund INTEGER NOT NULL DEFAULT 0,minimum_payment INTEGER,interest_rate REAL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE profile(id INTEGER PRIMARY KEY AUTOINCREMENT,date_of_birth TEXT,retirement_age INTEGER DEFAULT 65,expected_return REAL DEFAULT 7,withdrawal_rate REAL DEFAULT 4,emergency_fund_months INTEGER NOT NULL DEFAULT 6,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE rich_life_vision_categories(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE rich_life_visions(id INTEGER PRIMARY KEY AUTOINCREMENT,rich_life_vision_category_id INTEGER REFERENCES rich_life_vision_categories(id)ON DELETE SET NULL,text TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE spending_plan_items(id INTEGER PRIMARY KEY AUTOINCREMENT,spending_plan_id INTEGER NOT NULL REFERENCES spending_plans(id)ON DELETE CASCADE,category TEXT NOT NULL,name TEXT NOT NULL,amount INTEGER NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE spending_plans(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,monthly_income INTEGER NOT NULL,gross_monthly_income INTEGER NOT NULL DEFAULT 0,pre_tax_investments INTEGER NOT NULL DEFAULT 0,is_current INTEGER NOT NULL DEFAULT 0,fixed_costs_misc_percent INTEGER NOT NULL DEFAULT 15,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE windfall_plan(id INTEGER PRIMARY KEY AUTOINCREMENT,savings_percent INTEGER NOT NULL DEFAULT 30,investments_percent INTEGER NOT NULL DEFAULT 50,guilt_free_percent INTEGER NOT NULL DEFAULT 10,debt_percent INTEGER NOT NULL DEFAULT 10,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

-- Rows the steps insert (created_at and updated_at left out):
-- document_meta: [{"id":1,"save_counter":0,"last_saved_by":null,"last_saved_at":null}]
-- profile: [{"id":1,"date_of_birth":null,"retirement_age":65,"expected_return":7,"withdrawal_rate":4,"emergency_fund_months":6}]
-- windfall_plan: [{"id":1,"savings_percent":30,"investments_percent":50,"guilt_free_percent":10,"debt_percent":10}]
