-- 多实例共享。使用毫秒时间戳，按相同的 UTC 时间判定生效与过期。

CREATE TABLE IF NOT EXISTS users (
    id BIGINT PRIMARY KEY, login TEXT NOT NULL, joined BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, uid BIGINT REFERENCES users, expires BIGINT NOT NULL, admin BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS codes (
    id BIGSERIAL PRIMARY KEY, digest TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
    batch TEXT NOT NULL, plan TEXT NOT NULL, deadline BIGINT NOT NULL,
    redeemed BIGINT, uid BIGINT REFERENCES users, voided BIGINT
);
-- 权益和次数分开。取消会员不影响独立购买的加量包。
CREATE TABLE IF NOT EXISTS grants (
    id BIGSERIAL PRIMARY KEY, uid BIGINT REFERENCES users, label TEXT NOT NULL,
    source TEXT NOT NULL, created BIGINT NOT NULL, begins BIGINT NOT NULL,
    ends BIGINT NOT NULL, member BIGINT NOT NULL, cancelled BIGINT
);
CREATE INDEX IF NOT EXISTS by_user ON grants(uid, ends);
CREATE TABLE IF NOT EXISTS credits (
    id BIGSERIAL PRIMARY KEY, grant_id BIGINT REFERENCES grants,
    begins BIGINT NOT NULL, ends BIGINT NOT NULL, total BIGINT NOT NULL, used BIGINT DEFAULT 0
);
CREATE INDEX IF NOT EXISTS by_grant ON credits(grant_id);
-- 账单不保存题库、提示词和回答。每笔预扣指向具体额度，退款回到原账户原周期。
CREATE TABLE IF NOT EXISTS calls (
    uid BIGINT REFERENCES users, request TEXT NOT NULL, credit BIGINT REFERENCES credits,
    task TEXT NOT NULL, model TEXT NOT NULL, created BIGINT NOT NULL, state TEXT NOT NULL,
    input BIGINT, output BIGINT, cost DOUBLE PRECISION, PRIMARY KEY(uid, request)
);
CREATE TABLE IF NOT EXISTS routes (task TEXT PRIMARY KEY, model TEXT NOT NULL);
-- FC 轮询可能落在另一台实例，授权过程不能放在进程内存里。
CREATE TABLE IF NOT EXISTS devices (
    digest TEXT PRIMARY KEY, secret TEXT NOT NULL, expires BIGINT NOT NULL,
    poll BIGINT NOT NULL, delay BIGINT NOT NULL, admin BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS limits (
    key TEXT PRIMARY KEY, until_ms BIGINT NOT NULL, hits INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pending ON calls(created) WHERE state='pending';

CREATE TABLE IF NOT EXISTS daily_quotes (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    lines TEXT NOT NULL,
    start_day INTEGER NOT NULL
);
