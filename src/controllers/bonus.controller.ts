import { NextFunction, Request, Response } from "express";
import { bonusQueue } from "../queue";
import {
  spendBonusIdempotent,
} from "../services/bonus.service";

type AppError = Error & { status?: number };

function createAppError(message: string, status: number): AppError {
  const error = new Error(message) as AppError;
  error.status = status;
  return error;
}

export async function spendUserBonus(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const amount = Number(req.body?.amount);
    const bodyRequestId = req.body?.requestId;
    const headerRequestId = req.headers["idempotency-key"] as string;

    const requestId = headerRequestId || bodyRequestId;

    if (!Number.isInteger(amount) || amount <= 0) {
      throw createAppError("Сумма должна быть положительным числом", 400);
    }

    if (!requestId) {
      throw createAppError(
        "Необходимо указать идентификатор запроса (requestId в body или Idempotency-Key в header)",
        400,
      );
    }

    const result = await spendBonusIdempotent(req.params.id, amount, requestId);

    res.json({
      success: true,
      duplicated: result.duplicated,
    });
  } catch (error) {
    next(error);
  }
}

export async function enqueueExpireAccrualsJob(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await bonusQueue.add(
      "expireAccruals",
      {
        createdAt: new Date().toISOString(),
      },
      {
        jobId: "expire-accruals",
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1000,
        },
      },
    );

    res.json({ queued: true });
  } catch (error) {
    next(error);
  }
}
