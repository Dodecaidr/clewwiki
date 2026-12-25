import type { Locale } from '@/i18n/locale';

/**
 * The rules of a space: which page holds them, and what a fresh one starts as.
 *
 * The starter template lives here as a TypeScript module rather than in the
 * message catalogs because it is page content, not interface chrome: it is
 * written into a page once, edited there afterwards, and its Markdown carries
 * braces and placeholders that the ICU message formatter would try to read as
 * arguments. All languages sit side by side so none can be forgotten.
 *
 * Every line is a placeholder for the owner to replace. Nothing here states a
 * fact about anyone's project — an invented "we use pnpm 10" in a rules
 * document is worse than an empty heading, because an agent will believe it.
 */

export interface RulesTemplate {
  title: string;
  body: string;
}

const EN: RulesTemplate = {
  title: 'Project rules',
  body: `# Project rules

Read this before doing any work in this space. Replace every line below with
what is true for this project; delete what does not apply.

## Stack and versions

- Language and runtime: <!-- for example: TypeScript 5.9, Node.js 22 -->
- Framework: <!-- -->
- Database: <!-- -->
- Package manager and how to install: <!-- -->

## Conventions

- Commit messages: <!-- -->
- Branch names: <!-- -->
- Formatting and linting: <!-- which command decides, not which editor -->
- Tests: <!-- what has to have one, and how they are run -->

## What agents must not do

- <!-- for example: never run a migration against a live database -->
- <!-- for example: never edit files under vendor/ -->
- <!-- for example: never commit or push without being asked -->

## Where decisions live

- <!-- the space and section that holds architecture decisions -->
- <!-- who to ask when a decision is missing -->

## Review expectations

- <!-- who reviews, and what a change has to carry before review -->
- <!-- what is checked before something is called done -->
`,
};

const RU: RulesTemplate = {
  title: 'Правила проекта',
  body: `# Правила проекта

Прочитайте это перед любой работой в этом пространстве. Замените каждую строку
ниже на то, что верно для вашего проекта; лишнее удалите.

## Стек и версии

- Язык и рантайм: <!-- например: TypeScript 5.9, Node.js 22 -->
- Фреймворк: <!-- -->
- База данных: <!-- -->
- Пакетный менеджер и команда установки: <!-- -->

## Договорённости

- Сообщения коммитов: <!-- -->
- Имена веток: <!-- -->
- Форматирование и линтинг: <!-- какая команда решает, а не какой редактор -->
- Тесты: <!-- что обязано быть покрыто и как их запускать -->

## Чего агентам делать нельзя

- <!-- например: никогда не выполнять миграции на рабочей базе -->
- <!-- например: не править файлы в vendor/ -->
- <!-- например: не коммитить и не пушить без отдельной просьбы -->

## Где лежат решения

- <!-- пространство и раздел с архитектурными решениями -->
- <!-- у кого спрашивать, если решения нет -->

## Что ожидается от ревью

- <!-- кто ревьюит и что изменение должно нести с собой -->
- <!-- что проверяется, прежде чем работу считают сделанной -->
`,
};

const ES: RulesTemplate = {
  title: 'Reglas del proyecto',
  body: `# Reglas del proyecto

Lee esto antes de hacer cualquier trabajo en este espacio. Sustituye cada línea de abajo por
lo que sea cierto para este proyecto; borra lo que no aplique.

## Tecnología y versiones

- Lenguaje y entorno de ejecución: <!-- por ejemplo: TypeScript 5.9, Node.js 22 -->
- Framework: <!-- -->
- Base de datos: <!-- -->
- Gestor de paquetes y cómo instalar: <!-- -->

## Convenciones

- Mensajes de commit: <!-- -->
- Nombres de ramas: <!-- -->
- Formato y lint: <!-- qué comando decide, no qué editor -->
- Pruebas: <!-- qué tiene que tener una y cómo se ejecutan -->

## Lo que los agentes no deben hacer

- <!-- por ejemplo: nunca ejecutar una migración contra una base de datos en producción -->
- <!-- por ejemplo: nunca editar archivos bajo vendor/ -->
- <!-- por ejemplo: nunca hacer commit ni push sin que se pida -->

## Dónde viven las decisiones

- <!-- el espacio y la sección que guardan las decisiones de arquitectura -->
- <!-- a quién preguntar cuando falta una decisión -->

## Qué se espera de una revisión

- <!-- quién revisa y qué tiene que incluir un cambio antes de la revisión -->
- <!-- qué se comprueba antes de dar algo por terminado -->
`,
};

const JA: RulesTemplate = {
  title: 'プロジェクトのルール',
  body: `# プロジェクトのルール

このスペースで作業を始める前に読んでください。下の各行は、このプロジェクトの
実際の内容に置き換え、当てはまらないものは削除してください。

## 技術スタックとバージョン

- 言語とランタイム：<!-- 例：TypeScript 5.9、Node.js 22 -->
- フレームワーク：<!-- -->
- データベース：<!-- -->
- パッケージマネージャーとインストール方法：<!-- -->

## 規約

- コミットメッセージ：<!-- -->
- ブランチ名：<!-- -->
- フォーマットとlint：<!-- エディターではなく、どのコマンドを基準にするか -->
- テスト：<!-- 何にテストが必要か、どう実行するか -->

## エージェントがしてはいけないこと

- <!-- 例：稼働中のデータベースに対してマイグレーションを実行しない -->
- <!-- 例：vendor/以下のファイルを編集しない -->
- <!-- 例：指示がない限りcommitもpushもしない -->

## 決定事項の置き場所

- <!-- アーキテクチャの決定事項を置くスペースとセクション -->
- <!-- 決定がないときに誰に聞くか -->

## レビューで求めること

- <!-- 誰がレビューするか、レビュー前に変更に含めるべきもの -->
- <!-- 完了とする前に何を確認するか -->
`,
};

const ZH: RulesTemplate = {
  title: '项目规则',
  body: `# 项目规则

在本空间中做任何工作之前请先阅读。把下面每一行替换为本项目的实际情况，
不适用的删掉。

## 技术栈和版本

- 语言和运行时：<!-- 例如：TypeScript 5.9、Node.js 22 -->
- 框架：<!-- -->
- 数据库：<!-- -->
- 包管理器及安装方法：<!-- -->

## 约定

- 提交信息：<!-- -->
- 分支命名：<!-- -->
- 格式化和 lint：<!-- 以哪条命令为准，而不是以哪个编辑器为准 -->
- 测试：<!-- 哪些必须有测试，以及如何运行 -->

## 智能体禁止做的事

- <!-- 例如：绝不在线上数据库上执行迁移 -->
- <!-- 例如：绝不修改 vendor/ 下的文件 -->
- <!-- 例如：未经要求绝不提交或推送 -->

## 决定记录在哪里

- <!-- 存放架构决定的空间和章节 -->
- <!-- 找不到决定时问谁 -->

## 审核要求

- <!-- 由谁审核，改动提交审核前必须附带什么 -->
- <!-- 宣布完成之前要检查什么 -->
`,
};

const TEMPLATES: Record<Locale, RulesTemplate> = { en: EN, es: ES, ja: JA, ru: RU, zh: ZH };

/** The starter rules document in one language. */
export function rulesTemplate(locale: Locale): RulesTemplate {
  return TEMPLATES[locale];
}

/** The path segment a rules page gets when it is created from the template. */
export const RULES_PAGE_SLUG = 'rules';
