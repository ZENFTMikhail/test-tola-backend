import { sequelize } from "../db";
import { BonusTransaction } from "../models/BonusTransaction";
import { Op } from "sequelize";

type AppError = Error & { status?: number };

function createAppError(message: string, status: number): AppError {
  const error = new Error(message) as AppError;
  error.status = status;
  return error;
}

export async function getBalance(userId: string, transaction?: any): Promise<number> {
  const accruals = await BonusTransaction.findAll({
    where: {
      user_id: userId,
      type: "accrual",
      [Op.or]: [{ expires_at: { [Op.gt]: new Date() } }, { expires_at: null }],
    },
    transaction,
  });

  const spends = await BonusTransaction.findAll({
    where: {
      user_id: userId,
      type: "spend",
    },
    transaction,
  });

  const totalAccruals = accruals.reduce((sum, tx) => sum + tx.amount, 0);
  const totalSpends = spends.reduce((sum, tx) => sum + tx.amount, 0);

  return totalAccruals - totalSpends;
}

export async function spendBonusIdempotent(
  userId: string,
  amount: number,
  requestId: string,
): Promise<{ duplicated: boolean }> {
  return await sequelize.transaction(async (transaction) => {
    await BonusTransaction.findAll({
      where: { user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    const existing = await BonusTransaction.findOne({
      where: { request_id: requestId },
      transaction,
    });

    if (existing) {
      if (existing.user_id !== userId) {
        throw createAppError(
          "Этот идентификатор запроса уже использован для другого пользователя",
          409,
        );
      }

      if (existing.amount !== amount) {
        throw createAppError(
          "Идентификатор запроса уже использован с другой суммой",
          409,
        );
      }
      return { duplicated: true };
    }

    const balance = await getBalance(userId, transaction);
    if (balance < amount) {
      throw createAppError("Недостаточно бонусов для списания", 400);
    }

    await BonusTransaction.create(
      {
        user_id: userId,
        type: "spend",
        amount,
        expires_at: null,
        request_id: requestId,
      },
      { transaction },
    );

    return { duplicated: false };
  });
}

export async function expireAccruals(): Promise<number> {
  const expiredAccruals = await BonusTransaction.findAll({
    where: {
      type: "accrual",
      expires_at: {
        [Op.lt]: new Date(),
      },
    },
  });

  let processed = 0;

  for (const accrual of expiredAccruals) {
    const requestId = `expire:${accrual.id}`;
    try {
      await sequelize.transaction(async (transaction) => {
        const existing = await BonusTransaction.findOne({
          where: { request_id: requestId },
          transaction,
        });

        if (!existing) {
          await BonusTransaction.create(
            {
              user_id: accrual.user_id,
              type: "spend",
              amount: accrual.amount,
              expires_at: null,
              request_id: requestId,
            },
            { transaction },
          );

          processed++;
        } else {
          console.log(
            `[expireAccruals] Начисление ${accrual.id} уже обработано`,
          );
        }
      });
    } catch (error) {
      throw error;
    }
  }
  return processed;
}
