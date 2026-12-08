-- One-time transcription of existing detail artwork. Never overwrite merchant-entered facts
-- or recreate entries a merchant later removes. Exact SKU, title, brand and hero pin the revision.
CREATE TABLE IF NOT EXISTS storefront_content_migrations (
  key text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);

WITH claimed AS (
  INSERT INTO storefront_content_migrations(key)
  VALUES ('verified-product-facts-20261208')
  ON CONFLICT (key) DO NOTHING RETURNING key
), verified(id, name, brand, main_image, facts) AS (
  VALUES
    (
      '606c73b5-9251-4956-b1ce-a01e3eeab90c'::uuid,
      '진공 초당·찰옥수수', '클래식농원',
      '/uploads/be10b0ff-1d7f-48c1-90ab-895e18883606.jpg',
      '{"kind":"food","values":{"storage":"미개봉은 직사광선을 피해 서늘한 실온에 보관하세요. 개봉 후에는 바로 드시거나 밀봉해 냉장 보관하세요.","components":"진공 초당옥수수 또는 진공 찰옥수수 낱개 포장. 종류와 개수는 선택한 옵션을 확인하세요.","precautions":"데운 직후 포장과 내용물이 뜨거울 수 있으니 개봉할 때 주의하세요."}}'::jsonb
    ),
    (
      '1898c510-887c-48de-9031-10e251ef9d91'::uuid,
      '[밥주부 x 데코아르] 비비드 멜로우 초퍼', '데코아르',
      '/uploads/c1d5cbfb-f4b5-4df8-bfbc-3f8d87fbe126.jpg',
      '{"kind":"goods","values":{"model":"TKC-10046 · 약 93 × 93 × 244 mm","components":"본체, 300mL 유리용기 1개, 200mL 미니용기 3개, 조리용 뚜껑 2개, 보관용 뚜껑 4개, 4중·2중 칼날, USB-C 충전 케이블, 미니용기 미끄럼 방지 스티커, 설명서. 멀티탭은 별도 추가 옵션입니다.","materials":"무착색 유리, 스테인리스, PP, 실리콘 고무, POM","care":"칼날·용기·뚜껑·미끄럼 방지 패드는 분리해 세척할 수 있습니다. 본체는 물로 세척하지 마세요.","warranty":"구매일로부터 6개월 무상 A/S(소비자 과실로 인한 파손·고장은 제외)."}}'::jsonb
    )
)
UPDATE products_shop p SET product_facts = v.facts
FROM verified v CROSS JOIN claimed
WHERE p.id = v.id AND p.name = v.name AND p.brand = v.brand AND p.main_image = v.main_image
  AND p.product_facts IS NULL;
