// Private details in Russian and Chinese invoice text are hidden too (src/lib/mask.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { maskText } = await import("../src/lib/mask.ts");

const RU = `СЧЕТ-ФАКТУРА № 15 от 20.12.2026
Продавец: ООО «Тестовый поставщик»
Адрес: г. Пример, ул. Тестовая, д. 1
ИНН/КПП 7700000000/770001001
Тел.: +7 000 123-45-67
Р/с 40702810000000000001 в банке
Покупатель: Тестовая компания
№  Наименование товара  Кол-во  Цена  Сумма
1  Свитер кашемировый женский  50 шт  60,00 руб.  3 000,00 руб.
2  Труба стальная оцинкованная 50 мм  3000 кг  1,10 ₽  3 300,00 ₽
Итого: 6 300,00 ₽`;

test("Russian parties, address, tax id, phone and bank account are hidden", () => {
  const { text } = maskText(RU);
  for (const secret of ["Тестовый поставщик", "Пример", "7700000000", "123-45-67", "40702810000000000001", "Тестовая компания", "№ 15"])
    assert.ok(!text.includes(secret), `left in: ${secret}\n${text}`);
});

test("rouble prices are hidden whole, product names stay", () => {
  const { text } = maskText(RU);
  for (const price of ["60,00", "000,00", "1,10", "300,00", "3 000", "3 300", "6 300"]) assert.ok(!text.includes(price), `left in: ${price}\n${text}`);
  assert.match(text, /Свитер кашемировый женский/);
  assert.match(text, /Труба стальная оцинкованная 50 мм/);
});

test("spaces and no-break spaces as thousands separators are one amount", () => {
  for (const line of ["Итог по позиции 1 250,00", "Свитер 2 шт 1 250,00 2 500,00", "Свитер 2 шт 1 250,00 2 500,00"]) {
    const { text } = maskText(line);
    assert.ok(!/\d[  ]?\[/.test(text) && !/250|500/.test(text), `left in: ${text}`);
  }
});

const ZH = `商业发票
卖方：测试贸易有限公司
广州测试服装有限公司
联系人：王先生
电话：020-1234-5678
品名  数量  单价  金额
女式羊绒针织衫  50件  ¥60.00  3000元
不锈钢水槽  120件  38.00元  4560元
合计：人民币 7560元`;

test("Chinese company lines, contact, phone and yuan amounts are hidden, product names stay", () => {
  const { text } = maskText(ZH);
  for (const secret of ["测试贸易有限公司", "广州测试服装有限公司", "王先生", "1234-5678", "60.00", "3000", "38.00", "4560", "7560"])
    assert.ok(!text.includes(secret), `left in: ${secret}\n${text}`);
  assert.match(text, /女式羊绒针织衫/);
  assert.match(text, /不锈钢水槽/);
});

test("short labels only match as whole words: a product that starts the same way is kept", () => {
  for (const name of ["Аорта-стент медицинский, 10 шт", "Ипподромная попона, 5 шт", "Счетчик воды, 20 шт"]) assert.match(maskText(name).text, new RegExp(name.split(",")[0]));
});
