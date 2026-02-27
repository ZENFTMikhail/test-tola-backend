import request from "supertest";
import app from "../src/app";
import { sequelize } from "../src/db";
import { User } from "../src/models/User";
import { BonusTransaction } from "../src/models/BonusTransaction";

const TEST_USER_ID = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await sequelize.sync({ force: true });

  await User.create({
    id: TEST_USER_ID,
    name: "Test User",
  });

  await BonusTransaction.bulkCreate([
    {
      user_id: TEST_USER_ID,
      type: "accrual",
      amount: 300,
      expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      request_id: null,
    },
    {
      user_id: TEST_USER_ID,
      type: "accrual",
      amount: 100,
      expires_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      request_id: null,
    },
    {
      user_id: TEST_USER_ID,
      type: "spend",
      amount: 50,
      expires_at: null,
      request_id: "request-spend-001",
    },
  ]);
});

afterAll(async () => {
  await sequelize.close();
});

describe("BonusService integration", () => {
  test("повторный requestId возвращает duplicated", async () => {
    const requestId = `test-${Date.now()}`;

    const res1 = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: 50, requestId });

    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({ success: true, duplicated: false });

    const res2 = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: 50, requestId });

    expect(res2.status).toBe(200);
    expect(res2.body).toEqual({ success: true, duplicated: true });
  });

  test("тот же requestId с другой суммой возвращает 409", async () => {
    const requestId = `test-${Date.now()}`;

    await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: 50, requestId });

    const res = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: 100, requestId });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch("с другой суммой");
  });

  // ТЕСТ 3: Просроченные начисления не учитываются в балансе
  test("просроченное начисление не учитывается в балансе", async () => {
    // Создаем нового пользователя
    const user = await User.create({ name: "Expired Test User" });

    await BonusTransaction.bulkCreate([
      {
        user_id: user.id,
        type: "accrual",
        amount: 300,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        request_id: null,
      },
      {
        user_id: user.id,
        type: "accrual",
        amount: 100,
        expires_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        request_id: null,
      },
    ]);
    const res1 = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 350, requestId: `expired-${Date.now()}` });

    expect(res1.status).toBe(400);
    expect(res1.body.message).toMatch('Недостаточно бонусов');


    const res2 = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 300, requestId: `expired-${Date.now()}` });

    expect(res2.status).toBe(200);
    expect(res2.body.success).toBe(true);
  });

  // ТЕСТ 4: Проверка обязательности requestId
  test("запрос без requestId возвращает 400", async () => {
    const res = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: 50 });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(
      "Необходимо указать идентификатор запроса",
    );
  });

  // ТЕСТ 5: Проверка Idempotency-Key header
  test("Idempotency-Key header работает", async () => {
    const requestId = `header-${Date.now()}`;

    // Отправляем с header
    const res1 = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .set("Idempotency-Key", requestId)
      .send({ amount: 30 });

    expect(res1.status).toBe(200);
    expect(res1.body.duplicated).toBe(false);

    // Повтор с тем же header
    const res2 = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .set("Idempotency-Key", requestId)
      .send({ amount: 30 });

    expect(res2.status).toBe(200);
    expect(res2.body.duplicated).toBe(true);
  });

  // ТЕСТ 6: Проверка очереди (простой)
  test("запуск очереди возвращает успех", async () => {
    const res = await request(app).post("/jobs/expire-accruals");

    expect([200, 202]).toContain(res.status);
    expect(res.body.queued || res.body.success).toBeTruthy();
  });

  // ТЕСТ 7: Невалидная сумма
  test("запрос с отрицательной суммой возвращает 400", async () => {
    const res = await request(app)
      .post(`/users/${TEST_USER_ID}/spend`)
      .send({ amount: -10, requestId: `test-${Date.now()}` });

    expect(res.status).toBe(400);
  });
});
