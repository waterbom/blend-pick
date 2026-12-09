"use client";

type Props = {
  value: string;
  min: string;
  onChange: (value: string) => void;
  error: string;
  appliesTo?: string[];
};

export default function RequestedShipDate({ value, min, onChange, error, appliesTo }: Props) {
  const [year, month, day] = value.split("-");
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="requested-ship-date" className="ds-label">비고 · 희망 출고일 (선택)</label>
        {value && (
          <button type="button" className="mb-1.5 text-xs underline" onClick={() => onChange("")}>
            날짜 지우기
          </button>
        )}
      </div>
      <input id="requested-ship-date" name="requestedShipDate" type="date"
        className="ds-input min-w-0 max-w-full" value={value} min={min}
        onChange={e => onChange(e.target.value)} aria-invalid={!!error}
        aria-describedby={error ? "ship-date-hint ship-date-error" : "ship-date-hint"} />
      {error && <p id="ship-date-error" role="alert" data-field-error className="mt-1.5 text-xs text-red-700">{error}</p>}
      <p id="ship-date-hint" className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        {appliesTo && <strong className="block mb-1">희망일 적용 상품 · {appliesTo.join(", ")}<br />이미 선택한 다른 상품의 출고일은 바뀌지 않아요.</strong>}
        {value && !error ? (
          <>{year}년 {Number(month)}월 {Number(day)}일에 출고를 요청해요.<br />실제 출고일은 달라질 수 있어요.</>
        ) : (
          <>{Number(min.slice(5, 7))}월 {Number(min.slice(8))}일부터 희망 출고일을 선택할 수 있어요.<br />비워두면 기본 일정에 따라 출고해요.</>
        )}
      </p>
    </div>
  );
}
