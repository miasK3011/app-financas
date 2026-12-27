CREATE TABLE `conexoes_externas` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`instituicao` text NOT NULL,
	`situacao` text NOT NULL,
	`autorizacao_vence_em` integer,
	`criado_em` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `conexoes_externas_item_unique` ON `conexoes_externas` (`item_id`);--> statement-breakpoint
CREATE TABLE `contas_externas` (
	`id` text PRIMARY KEY NOT NULL,
	`conexao_id` text NOT NULL,
	`conta_externa_id` text NOT NULL,
	`nome` text NOT NULL,
	`final` text,
	`cartao_id` text,
	`data_inicial` integer,
	FOREIGN KEY (`conexao_id`) REFERENCES `conexoes_externas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cartao_id`) REFERENCES `cartoes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contas_externas_conta_unique` ON `contas_externas` (`conta_externa_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `contas_externas_cartao_unique` ON `contas_externas` (`cartao_id`);--> statement-breakpoint
CREATE INDEX `contas_externas_conexao_idx` ON `contas_externas` (`conexao_id`);--> statement-breakpoint
CREATE TABLE `sincronizacoes` (
	`id` text PRIMARY KEY NOT NULL,
	`conta_externa_id` text NOT NULL,
	`iniciada_em` integer NOT NULL,
	`finalizada_em` integer NOT NULL,
	`resultado` text NOT NULL,
	`criadas` integer DEFAULT 0 NOT NULL,
	`reconhecidas` integer DEFAULT 0 NOT NULL,
	`em_duvida` integer DEFAULT 0 NOT NULL,
	`ignoradas` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`conta_externa_id`) REFERENCES `contas_externas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sincronizacoes_conta_idx` ON `sincronizacoes` (`conta_externa_id`,`finalizada_em`);--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `conta_externa_id` text REFERENCES contas_externas(id);--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `sincronizacao_id` text REFERENCES sincronizacoes(id);--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `situacao_banco` text;--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `ausencias` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `ausente_desde` integer;--> statement-breakpoint
ALTER TABLE `lancamentos_externos` ADD `mudanca_pendente` text;--> statement-breakpoint
CREATE INDEX `lancamentos_externos_conta_idx` ON `lancamentos_externos` (`conta_externa_id`);--> statement-breakpoint
CREATE INDEX `lancamentos_externos_sincronizacao_idx` ON `lancamentos_externos` (`sincronizacao_id`);