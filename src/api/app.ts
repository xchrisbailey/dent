import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { AccountService } from "../services/AccountService.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { TransferService } from "../services/TransferService.ts";
import { DentApi } from "./DentApi.ts";
import {
  AccountsHandlersLive,
  SystemHandlersLive,
  TransactionsHandlersLive,
  TransfersHandlersLive,
} from "./handlers.ts";

export function makeApiLayer() {
  const ServicesLive = Layer.mergeAll(
    AccountService.layer,
    TransactionService.layer,
    TransferService.layer,
  );
  const HandlersLive = Layer.mergeAll(
    SystemHandlersLive,
    AccountsHandlersLive,
    TransactionsHandlersLive,
    TransfersHandlersLive,
  );

  return HttpApiBuilder.layer(DentApi).pipe(
    Layer.provide(HandlersLive),
    HttpRouter.provideRequest(ServicesLive),
  );
}
