import { Queue, Worker } from "bullmq";
import { redis } from "./redis";
import { expireAccruals } from "./services/bonus.service";

const queueConnection = redis.duplicate();

export const bonusQueue = new Queue("bonusQueue", {
  connection: queueConnection,
});

let expireAccrualsWorker: Worker | null = null;

export function startExpireAccrualsWorker(): Worker {
  if (expireAccrualsWorker) {
    return expireAccrualsWorker;
  }

  expireAccrualsWorker = new Worker(
    "bonusQueue",
    async (job) => {
      if (job.name === "expireAccruals") {
        console.log(
          `[worker] Запуск обработки просроченных начислений, задача=${job.id}, попытка=${job.attemptsMade + 1}`,
        );

        try {
          const processed = await expireAccruals();
          return { processed };
        } catch (error) {
          console.error(`[worker] Ошибка при обработке:`, error);
          throw error;
        }
      }
    },
    {
      connection: redis.duplicate(),
      concurrency: 1,
    },
  );

  expireAccrualsWorker.on("failed", (job, err) => {
    console.error(`[worker] Задача ${job?.id} завершилась с ошибкой:`, err);
  });

  expireAccrualsWorker.on("completed", (job, result) => {
    console.log(`[worker] Задача ${job.id} успешно выполнена, результат:`, result);
  });

  return expireAccrualsWorker;
}