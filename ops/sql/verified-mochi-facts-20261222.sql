-- Correct the specific reviewed mochi listing once. Preserve subsequent merchant edits.
CREATE TABLE IF NOT EXISTS storefront_content_migrations (
  key text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);
WITH claimed AS (
  INSERT INTO storefront_content_migrations(key)
  VALUES ('verified-mochi-facts-20261222')
  ON CONFLICT (key) DO NOTHING RETURNING key
)
UPDATE products_shop p
SET product_facts = jsonb_set(p.product_facts, '{values}', ((p.product_facts->'values') - 'useBy'::text) || jsonb_build_object(
      'storage','수령 즉시 냉장 또는 냉동 보관해 주세요. 냉장 2~3일 / 냉동 10개월 (공급사 보관 안내).',
      'dispatch','출고까지 평일 기준 약 5일 소요될 수 있으며, 주문량에 따라 더 지연될 수 있습니다.'
    )),
    updated_at = NOW()
FROM claimed
WHERE p.id = '950c5f55-9d4b-46e3-b895-bda2bb791129'::uuid
  AND p.name = '[cute_booqoo x 모크] 겹겹이모찌 초코 & 말차'
  AND p.brand = '모크'
  AND p.main_image = '/uploads/32ddb523-7f05-4ec2-b54a-0241f69f51c0.jpg'
  AND p.product_facts->>'kind' = 'food'
  AND p.product_facts #>> '{values,useBy}' = '냉장 2~3일 / 냉동 10개월'
  AND p.product_facts #>> '{values,storage}' = '냉동보관'
  AND NOT ((p.product_facts->'values') ? 'dispatch');
