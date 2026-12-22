// pg 와 시험용 PGlite 를 같이 받기 위한 최소 모양. 행 모양은 테이블마다 달라 쿼리한 곳에서 좁힌다.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }> };
