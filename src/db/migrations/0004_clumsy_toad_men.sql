CREATE TABLE `duplicatas_descartadas` (
	`compra_a_id` text NOT NULL,
	`compra_b_id` text NOT NULL,
	`criado_em` integer NOT NULL,
	PRIMARY KEY(`compra_a_id`, `compra_b_id`),
	FOREIGN KEY (`compra_a_id`) REFERENCES `compras`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`compra_b_id`) REFERENCES `compras`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `lancamentos_externos` (
	`id` text PRIMARY KEY NOT NULL,
	`fonte` text NOT NULL,
	`chave` text NOT NULL,
	`lote_importacao_id` text,
	`assinatura_id` text,
	`cartao_id` text,
	`descricao_original` text NOT NULL,
	`valor` integer NOT NULL,
	`data` integer NOT NULL,
	`parcela_numero` integer DEFAULT 1 NOT NULL,
	`parcelas_total` integer DEFAULT 1 NOT NULL,
	`decisao` text NOT NULL,
	`compra_id` text,
	`numero_parcela` integer,
	`criado_em` integer NOT NULL,
	`decidido_em` integer,
	FOREIGN KEY (`lote_importacao_id`) REFERENCES `lotes_importacao`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assinatura_id`) REFERENCES `assinaturas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cartao_id`) REFERENCES `cartoes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`compra_id`) REFERENCES `compras`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lancamentos_externos_fonte_chave_unique` ON `lancamentos_externos` (`fonte`,`chave`);--> statement-breakpoint
CREATE INDEX `lancamentos_externos_compra_idx` ON `lancamentos_externos` (`compra_id`);--> statement-breakpoint
CREATE INDEX `lancamentos_externos_lote_idx` ON `lancamentos_externos` (`lote_importacao_id`);--> statement-breakpoint
CREATE INDEX `lancamentos_externos_decisao_idx` ON `lancamentos_externos` (`decisao`);