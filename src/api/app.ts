import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { AccountService } from "../services/AccountService.ts";
import { CategoryService } from "../services/CategoryService.ts";
import { RuleService } from "../services/RuleService.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { TransferService } from "../services/TransferService.ts";
import { DentApi } from "./DentApi.ts";
import {
  AccountsHandlersLive,
  CategoriesHandlersLive,
  RulesHandlersLive,
  SystemHandlersLive,
  TransactionsHandlersLive,
  TransfersHandlersLive,
} from "./handlers.ts";

export function makeApiLayer() {
  const CategoryLive = CategoryService.layer;
  const RuleLive = RuleService.layer.pipe(Layer.provideMerge(CategoryLive));
  const TransactionLive = TransactionService.layer.pipe(
    Layer.provideMerge(RuleLive),
  );
  const ServicesLive = Layer.mergeAll(
    AccountService.layer,
    TransactionLive,
    TransferService.layer,
  );
  const HandlersLive = Layer.mergeAll(
    SystemHandlersLive,
    AccountsHandlersLive,
    CategoriesHandlersLive,
    RulesHandlersLive,
    TransactionsHandlersLive,
    TransfersHandlersLive,
  );

  return HttpApiBuilder.layer(DentApi).pipe(
    Layer.provide(HandlersLive),
    HttpRouter.provideRequest(ServicesLive),
  );
}
