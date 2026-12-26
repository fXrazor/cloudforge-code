/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { endpointElementId } from './connectionEndpoints.ts';
import { createHistory, historyReducer, type Action, type Architecture, type BoardItem, type History } from './model.ts';
import { parseItem } from './drawingItems.ts';
import { columnFromText, editTable, keyName, parseRelation, parseTable, relationHeads, singular, tableHeight, tableSpace, withPlainTables } from './schema.ts';
import { headerTextColor } from './shapes.ts';
import { drawSchema, schemaOf } from './schemaDrawing.ts';
import { readSchema, schemaKind, schemaMarkdown, toDbml, toMermaid, toSql, writeSchema, type Schema } from './schemaText.ts';

const shop = `Project shop { database_type: 'PostgreSQL' }
// People who buy
Table customers as C [headercolor: #1f6feb] {
  id integer [pk, increment]
  email varchar(255) [not null, unique, note: 'Lower case, it\\'s checked']
  created_at timestamptz [not null, default: \`now()\`]
  Note: 'Everyone with an account'
}
Table orders {
  id integer [pk, increment]
  customer_id integer [not null, ref: > C.id]
  status order_status [not null, default: 'new']
  total numeric(10,2) [default: 0]
  indexes {
    (customer_id, status) [name: 'orders_by_customer']
  }
}
Table order_items {
  order_id integer
  product_id integer
  amount integer [not null]
  indexes { (order_id, product_id) [pk] }
}
Table products { id integer [pk]
  name text }
Table invoices {
  id integer [pk]
  order_id integer [unique]
}
Enum order_status { new
  paid [note: 'Money is in']
  "sent out" }
Ref: order_items.order_id > orders.id [delete: cascade]
Ref items { order_items.product_id > products.id }
Ref: orders.id - invoices.order_id
TableGroup Sales { orders
  order_items }`;
const read = (text: string) => { const found = readSchema(text); assert.ok(found, 'nothing was read'); return found; };
const table = (schema: Schema, name: string) => schema.tables.find(entry => entry.name === name)!;
const joins = (schema: Schema) => schema.relations.map(entry => `${entry.from}(${entry.fromColumns}) ${entry.many ? '<>' : '>'} ${entry.to}(${entry.toColumns})${entry.onDelete ? ' ' + entry.onDelete : ''}`).sort();

test('DBML is read and written again without losing anything', () => {
	const { schema, notes } = read(shop); assert.deepEqual(notes, []); assert.deepEqual(schema.tables.map(entry => entry.name), ['customers', 'orders', 'order_items', 'products', 'invoices', 'order_status']);
	assert.deepEqual(table(schema, 'customers'), { name: 'customers', colour: '#1f6feb', note: 'Everyone with an account', columns: [{ name: 'id', type: 'integer', pk: true, auto: true }, { name: 'email', type: 'varchar(255)', required: true, unique: true, note: `Lower case, it's checked` }, { name: 'created_at', type: 'timestamptz', required: true, default: 'now()' }] });
	assert.deepEqual(table(schema, 'order_items').columns.map(column => [column.name, !!column.pk]), [['order_id', true], ['product_id', true], ['amount', false]]);
	assert.equal(table(schema, 'orders').columns[2].default, `'new'`); assert.equal(table(schema, 'orders').columns[3].type, 'numeric(10,2)'); assert.deepEqual(table(schema, 'orders').indexes, [{ columns: ['customer_id', 'status'], name: 'orders_by_customer' }]);
	assert.deepEqual(table(schema, 'order_status').columns, [{ name: 'new', type: '' }, { name: 'paid', type: '', note: 'Money is in' }, { name: 'sent out', type: '' }]);
	assert.deepEqual(joins(schema), ['invoices(order_id) > orders(id)', 'order_items(order_id) > orders(id) cascade', 'order_items(product_id) > products(id)', 'orders(customer_id) > customers(id)']); assert.deepEqual(schema.groups, [{ name: 'Sales', tables: ['orders', 'order_items'] }]);
	assert.deepEqual(read(toDbml(schema)).schema, schema);
});

test('partials, many to many, composite keys and schemas in DBML', () => {
	const { schema } = read(`TablePartial stamps [headercolor: #0f0] {\n created_at timestamp\n updated_at timestamp }\nTable core.users { ~stamps\n id uuid [pk]\n updated_at date }\nTable "order lines" {\n merchant int [pk]\n country char(2) [pk]\n}\nTable pays {\n m int\n c char(2) }\nTable tags { id int [pk] }\nRef: pays.(m, c) > "order lines".(merchant, country)\nRef: core.users.id <> tags.id\nRef: pays.gone > tags.id\nRef: ghosts.id > tags.id`);
	assert.deepEqual(table(schema, 'core.users').columns.map(column => column.name + ' ' + column.type), ['created_at timestamp', 'updated_at date', 'id uuid']); assert.equal(table(schema, 'core.users').colour, '#00ff00');
	assert.deepEqual(joins(schema), ['core.users(id) <> tags(id)', 'pays() > tags()', 'pays(m,c) > order lines(merchant,country)']); assert.equal(read(`Table a { id int [pk] }\nRef: a.b > c.d`).notes.length, 1);
	assert.match(toSql(schema, 'postgres'), /CREATE TABLE core\.users_tags \(\n  users_id uuid NOT NULL,\n  tags_id int(?:eger)? NOT NULL,\n  PRIMARY KEY \(users_id, tags_id\)/);
});

test('SQL of the usual databases is read', () => {
	const postgres = read(`-- dump\nSET search_path = public;\nCREATE TYPE public.mood AS ENUM ('ok', 'it''s bad');\nCREATE TABLE public.users (\n  id bigint NOT NULL,\n  "Full Name" character varying(80) DEFAULT 'x, y'::character varying NOT NULL,\n  tags text[] , feeling public.mood,\n  price numeric(10, 2) CHECK (price > 0),\n  born timestamp(3) without time zone DEFAULT now(),\n  CONSTRAINT users_ck CHECK ((id > 0))\n);\nCREATE FUNCTION x() RETURNS trigger AS $$ BEGIN CREATE TABLE no (a int); END; $$ LANGUAGE plpgsql;\nCREATE TABLE IF NOT EXISTS posts (id serial PRIMARY KEY, user_id bigint REFERENCES users ON DELETE SET NULL ON UPDATE CASCADE, boss int REFERENCES posts(id));\nALTER TABLE ONLY public.users ADD CONSTRAINT users_pkey PRIMARY KEY (id);\nALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('users_id_seq'::regclass);\nCREATE UNIQUE INDEX u ON public.users USING btree ("Full Name");\nCREATE INDEX i ON posts (user_id, id DESC);\nCOMMENT ON COLUMN public.users.price IS 'In euro';\nCOMMENT ON TABLE users IS 'People';`).schema;
	assert.deepEqual(postgres.tables.map(entry => entry.name), ['mood', 'users', 'posts']); assert.deepEqual(table(postgres, 'mood').columns.map(column => column.name), ['ok', `it's bad`]);
	assert.deepEqual(table(postgres, 'users').columns, [{ name: 'id', type: 'bigint', pk: true, auto: true }, { name: 'Full Name', type: 'varchar(80)', required: true, default: `'x, y'`, unique: true }, { name: 'tags', type: 'text[]' }, { name: 'feeling', type: 'mood' }, { name: 'price', type: 'numeric(10,2)', note: 'In euro' }, { name: 'born', type: 'timestamp(3)', default: 'now()' }]);
	assert.equal(table(postgres, 'users').note, 'People'); assert.deepEqual(table(postgres, 'posts').indexes, [{ columns: ['user_id', 'id'], name: 'i' }]); assert.deepEqual(joins(postgres), ['posts(boss) > posts(id)', 'posts(user_id) > users(id) set null']);
	const mysql = read('CREATE TABLE `shop`.`items` (\n  `id` int(10) unsigned NOT NULL AUTO_INCREMENT COMMENT \'The \\\'key\\\'\',\n  `kind` enum(\'a\',\'b\') CHARACTER SET utf8 NOT NULL DEFAULT \'a\',\n  `cart_id` int unsigned,\n  `changed` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `k` (`kind`,`cart_id`),\n  KEY `cart` (`cart_id`),\n  CONSTRAINT `fk` FOREIGN KEY (`cart_id`) REFERENCES `carts` (`id`) ON DELETE CASCADE\n) ENGINE=InnoDB COMMENT=\'Things\';\n/*!40000 x */;\nINSERT INTO `items` VALUES (1,\'a;b\');\nCREATE TABLE `carts` (`id` int unsigned PRIMARY KEY);').schema;
	assert.deepEqual(table(mysql, 'shop.items').columns[0], { name: 'id', type: 'int(10) unsigned', auto: true, note: `The 'key'`, pk: true }); assert.equal(table(mysql, 'shop.items').columns[1].type, `enum('a','b')`); assert.equal(table(mysql, 'shop.items').note, 'Things'); assert.equal(table(mysql, 'shop.items').indexes!.length, 2); assert.deepEqual(joins(mysql), ['shop.items(cart_id) > carts(id) cascade']);
	const server = read(`CREATE TABLE [dbo].[Parents]([ParentId] [int] IDENTITY(1,1) NOT NULL, [Name] [nvarchar](max) NULL CONSTRAINT [d] DEFAULT ((0)), CONSTRAINT [PK] PRIMARY KEY CLUSTERED ([ParentId] ASC) WITH (PAD_INDEX = OFF) ON [PRIMARY]) ON [PRIMARY]\nGO\nCREATE TABLE [dbo].[Kids]([KidId] [uniqueidentifier] NOT NULL PRIMARY KEY, [ParentId] [int] NOT NULL)\nGO\nALTER TABLE [dbo].[Kids]  WITH CHECK ADD  CONSTRAINT [FK] FOREIGN KEY([ParentId]) REFERENCES [dbo].[Parents] ([ParentId])\nGO`).schema;
	assert.deepEqual(table(server, 'Parents').columns, [{ name: 'ParentId', type: 'int', auto: true, pk: true }, { name: 'Name', type: 'nvarchar(max)', default: '0' }]); assert.deepEqual(joins(server), ['Kids(ParentId) > Parents(ParentId)']);
});

test('every SQL that is written can be read again', () => {
	const { schema } = read(shop);
	for (const dialect of ['postgres', 'mysql', 'sqlserver', 'sqlite'] as const) {
		const sql = toSql(schema, dialect); const again = read(sql).schema; assert.deepEqual(joins(again), joins(schema), dialect); const names = (from: Schema) => from.tables.filter(entry => !entry.values).map(entry => entry.name + ':' + entry.columns.map(column => column.name + (column.pk ? '*' : '') + (column.required ? '!' : '') + (column.auto ? '+' : ''))); assert.deepEqual(names(again), names(schema), dialect);
	}
	assert.match(toSql(schema, 'postgres'), /CREATE TYPE order_status AS ENUM \('new', 'paid', 'sent out'\);/); assert.match(toSql(schema, 'mysql'), /status enum\('new', 'paid', 'sent out'\) NOT NULL DEFAULT 'new'/); assert.match(toSql(schema, 'sqlserver'), /created_at datetimeoffset NOT NULL DEFAULT SYSUTCDATETIME\(\)/); assert.match(toSql(schema, 'sqlite'), /id integer PRIMARY KEY AUTOINCREMENT/);
	assert.match(toSql(read('Table user { id uuid [pk]\n order int }').schema, 'mysql'), /CREATE TABLE `user` \(\n  id char\(36\) NOT NULL,\n  `order` int,/);
});

test('Mermaid entity diagrams are read and written', () => {
	const { schema } = read('erDiagram\n  direction LR\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE-ITEM : contains\n  p[Person] {\n    string id PK "The number"\n    string? nick UK\n  }\n  p }o..o{ TEAM : "is in"\n  CUSTOMER { int id PK }\n  CUSTOMER {\n    int id PK\n  }\n  ORDER {\n    int number PK\n    int customer_id FK\n  }\n  CAR 1 to zero or more NAMED-DRIVER : allows');
	assert.deepEqual(schema.tables.map(entry => entry.name).sort(), ['CAR', 'CUSTOMER', 'LINE-ITEM', 'NAMED-DRIVER', 'ORDER', 'Person', 'TEAM']); assert.deepEqual(table(schema, 'Person').columns, [{ name: 'id', type: 'string', pk: true, note: 'The number' }, { name: 'nick', type: 'string', unique: true }]);
	assert.deepEqual(joins(schema), ['LINE-ITEM() > ORDER()', 'NAMED-DRIVER() > CAR()', 'ORDER(customer_id) > CUSTOMER(id)', 'Person() <> TEAM()']); assert.deepEqual(schema.relations.find(entry => entry.from === 'LINE-ITEM')!.heads, { startHead: 'one-many', endHead: 'only-one' });
	const text = toMermaid(read(shop).schema); assert.match(text, /customers \|\|--o\{ orders : "customer_id"/); assert.match(text, /orders \|o--o\| invoices : "order_id"/); assert.match(text, /order_status status "new, paid, sent out"/); assert.deepEqual(joins(read(text).schema).map(entry => entry.replace(' cascade', '')), joins(read(shop).schema).map(entry => entry.replace(' cascade', '')));
});

test('other text is not taken for a schema', () => {
	for (const text of ['resource "azurerm_table" "x" {\n  name = "a"\n}', 'Add a table for the orders', 'flowchart LR\n A-->B', 'create table', 'SELECT * FROM users']) { assert.equal(schemaKind(text), undefined, text); assert.equal(readSchema(text), undefined); }
	assert.equal(schemaKind('```sql\ncreate table a (id int)\n```'), 'sql'); assert.equal(readSchema('```sql\ncreate table a (id int)\n```')!.schema.tables[0].name, 'a');
	const started = Date.now(); readSchema('CREATE TABLE a (' + '('.repeat(50_000)); readSchema('Table a {' + '['.repeat(50_000)); readSchema(`CREATE TABLE a (b text DEFAULT '` + `\\'`.repeat(50_000)); assert.ok(Date.now() - started < 3000);
});

// ---- On the canvas

let made = 0; const id = () => 'n' + ++made; const empty = { name: 'Shop', provider: 'azure', region: '', resources: [], items: [], connections: [] } as unknown as Architecture;
const drawn = (text: string) => { const drawing = drawSchema(read(text).schema, { x: 0, y: 0 }, id)!; return createHistory({ ...empty, ...drawing }); };
const run = (history: History, ...actions: Action[]) => actions.reduce(historyReducer, history); const canvas = (command: Extract<Action, { type: 'canvas' }>['command']): Action => ({ type: 'canvas', command });
const called = (history: History, name: string) => history.present.items.find(item => item.text === name)!; const column = (item: BoardItem, name: string) => item.table!.columns.find(entry => entry.name === name)!;
const row = (item: BoardItem, name: string) => Math.round((tableSpace.head + (item.table!.columns.indexOf(column(item, name)) + 0.5) * tableSpace.row) / item.height * 1000) / 1000;

test('a schema is drawn without tables on top of each other, and read back as it was', () => {
	const history = drawn(shop); const { items, connections } = history.present; const tables = items.filter(item => item.table); assert.equal(tables.length, 6); assert.equal(connections.length, 4);
	for (const one of tables) { assert.equal(one.height, tableHeight(one.table!.columns.length)); for (const other of tables) { const [a, b] = [one.positions.visual, other.positions.visual]; assert.ok(one === other || a.x + one.width <= b.x || b.x + other.width <= a.x || a.y + one.height <= b.y || b.y + other.height <= a.y, `${one.text} covers ${other.text}`); } }
	assert.ok(called(history, 'customers').positions.visual.x < called(history, 'orders').positions.visual.x, 'what is pointed at stands left'); assert.deepEqual(called(history, 'Sales').members.length, 2);
	assert.deepEqual(schemaOf(history.present), read(shop).schema); const line = connections.find(entry => endpointElementId(entry.source) === called(history, 'orders').id)!; assert.deepEqual([line.startHead, line.endHead], ['zero-many', 'only-one']); assert.equal(line.source.kind === 'element' && line.source.anchor!.y, row(called(history, 'orders'), 'customer_id'));
	assert.deepEqual(items.filter(item => item.table).map(item => parseItem(JSON.parse(JSON.stringify(item)))), items.filter(item => item.table), 'a saved table comes back');
});

test('a line follows its column, and goes with it', () => {
	let history = drawn(shop); const orders = called(history, 'orders'); const customer = column(orders, 'customer_id'); const lineOf = () => history.present.connections.find(entry => entry.relation?.from[0] === customer.id);
	history = run(history, canvas({ kind: 'table', id: orders.id, edit: { op: 'move', id: customer.id, to: 3 } })); assert.equal((lineOf()!.source as { anchor: { y: number } }).anchor.y, row(called(history, 'orders'), 'customer_id'));
	history = run(history, canvas({ kind: 'table', id: orders.id, edit: { op: 'column', id: customer.id, patch: { required: false, unique: true } } })); assert.deepEqual([lineOf()!.startHead, lineOf()!.endHead], ['zero-one', 'zero-one']);
	history = run(history, canvas({ kind: 'move', mode: 'visual', positions: { [orders.id]: { x: -2000, y: 0 } } })); assert.equal((lineOf()!.source as { port: string }).port, 'output', 'the line leaves from the side that faces the other table');
	history = run(history, canvas({ kind: 'table', id: orders.id, edit: { op: 'table', patch: { show: 'keys' } } })); assert.equal(called(history, 'orders').height, tableHeight(2)); history = run(history, canvas({ kind: 'table', id: orders.id, edit: { op: 'remove', id: customer.id } })); assert.equal(lineOf(), undefined);
	history = run(history, { type: 'undo' }); assert.ok(lineOf()); history = run(history, canvas({ kind: 'delete', ids: [orders.id] })); assert.equal(lineOf(), undefined);
});

test('a line drawn between two tables makes the foreign key', () => {
	let history = drawn('Table users { id bigserial [pk]\n boss_id bigint }\nTable posts { id int [pk]\n user_id bigint }\nTable notes { id int [pk] }'); const [users, posts, notes] = ['users', 'posts', 'notes'].map(name => called(history, name));
	// From the key to a table: it gets a new column of the right type.
	history = run(history, canvas({ kind: 'relate', id: 'r1', from: { table: users.id, column: column(users, 'id').id }, to: { table: notes.id } })); const key = column(called(history, 'notes'), 'user_id'); assert.deepEqual({ ...key, id: '' }, { id: '', name: 'user_id', type: 'bigint', required: true }); assert.equal(endpointElementId(history.present.connections[0].source), notes.id);
	// Between two columns, either way round, and within one table.
	history = run(history, canvas({ kind: 'relate', id: 'r2', from: { table: users.id, column: column(users, 'id').id }, to: { table: posts.id, column: column(posts, 'user_id').id } }), canvas({ kind: 'relate', id: 'r3', from: { table: users.id, column: column(users, 'boss_id').id }, to: { table: users.id, column: column(users, 'id').id } }));
	assert.deepEqual(joins(schemaOf(history.present)), ['notes(user_id) > users(id)', 'posts(user_id) > users(id)', 'users(boss_id) > users(id)']); assert.equal(run(history, canvas({ kind: 'relate', id: 'r4', from: { table: posts.id, column: column(posts, 'user_id').id }, to: { table: users.id } })), history, 'the same relation twice is nothing');
	// An ordinary connector between tables, and one dropped on the open canvas.
	history = run(history, { type: 'connect', source: posts.id, target: notes.id }); assert.ok(schemaOf(history.present).relations.some(entry => entry.from === 'posts' && entry.fromColumns[0] === 'note_id'));
	history = run(history, canvas({ kind: 'relate', id: 'r5', from: { table: users.id, column: column(users, 'id').id }, to: { table: 'fresh' }, at: { x: 900, y: 900 } })); assert.deepEqual(called(history, 'new_table').table!.columns.map(entry => entry.name), ['id', 'user_id']); assert.equal(called(run(history, { type: 'undo' }), 'new_table'), undefined);
	history = run(history, canvas({ kind: 'relation', id: 'r2', patch: { onDelete: 'cascade' } })); assert.equal(history.present.connections.find(line => line.id === 'r2')!.relation!.onDelete, 'cascade');
});

test('an end of a relation can be dragged to another column, and the look stays', () => {
	let history = drawn('Table users { id int [pk]\n code text [unique] }\nTable posts { id int [pk]\n user_id int [not null]\n user_code text\n Note: \'Kept\' }\nTable places { id int [pk] }\nRef: posts.user_id > users.id [delete: cascade]'); const [users, posts, places] = ['users', 'posts', 'places'].map(name => called(history, name)); const line = history.present.connections[0].id;
	history = run(history, { type: 'updateConnection', id: line, patch: { stroke: '#ff0000' } }); const drag = (side: 'source' | 'target', item: BoardItem, name?: string): Action => ({ type: 'reconnectConnection', id: line, side, endpoint: { kind: 'element', elementId: item.id, port: 'input', anchor: { x: 0, y: name ? row(item, name) : 0.05 } } });
	history = run(history, drag('source', posts, 'user_code'), drag('target', users, 'code')); assert.deepEqual(joins(schemaOf(history.present)), ['posts(user_code) > users(code) cascade']); const now = history.present.connections[0]; assert.deepEqual([now.stroke, now.relation!.onDelete, now.endHead], ['#ff0000', 'cascade', 'zero-one']);
	history = run(history, drag('target', places)); assert.deepEqual(joins(schemaOf(history.present)), ['posts(user_code) > places(id) cascade']);
	history = run(history, canvas({ kind: 'relate', id: 'again', from: { table: posts.id, column: column(posts, 'user_id').id }, to: { table: users.id }, instead: line })); assert.deepEqual(joins(schemaOf(history.present)), ['posts(user_id) > users(id)']);
	history = run(history, { type: 'updateItem', id: posts.id, patch: { text: 'everything_that_people_have_written' } }); assert.ok(called(history, 'everything_that_people_have_written').width > posts.width);
	const sql = readSchema('CREATE TABLE users (id int PRIMARY KEY, code text UNIQUE); CREATE TABLE everything_that_people_have_written (id int PRIMARY KEY);')!.schema; history = run(history, canvas({ kind: 'schema', schema: sql, only: [users.id, posts.id, places.id], seed: 's', at: { x: 0, y: 0 }, loose: true })); assert.equal(called(history, 'everything_that_people_have_written').table!.note, 'Kept', 'SQL has no room for a note, so it stays');
});

test('a column is typed in one line', () => {
	const typed = (text: string) => { const { id: _id, ...rest } = columnFromText(text, 'c')!; return rest; };
	assert.deepEqual(typed('id serial pk'), { name: 'id', type: 'serial', pk: true }); assert.deepEqual(typed('email varchar(255) not null unique'), { name: 'email', type: 'varchar(255)', required: true, unique: true }); assert.deepEqual(typed("status text default 'to do' [not null]"), { name: 'status', type: 'text', required: true, default: "'to do'" }); assert.deepEqual(typed('price: numeric(10, 2),'), { name: 'price', type: 'numeric(10, 2)' });
	assert.deepEqual(['customer_id', 'created_at', 'is_open', 'total', 'title', 'notes', '"full name"'].map(text => typed(text)).map(entry => entry.name + ' ' + entry.type), ['customer_id integer', 'created_at timestamp', 'is_open boolean', 'total numeric(10,2)', 'title varchar(255)', 'notes text', 'full name varchar(255)']); assert.equal(columnFromText('  ', 'c'), undefined);
});

test('an edited text changes the tables and leaves them where they are', () => {
	let history = drawn(shop); const at = { x: 40, y: 60 }; const ids = () => history.present.items.filter(item => item.table).map(item => item.id); const orders = called(history, 'orders'); history = run(history, canvas({ kind: 'move', mode: 'visual', positions: { [orders.id]: at } }), { type: 'updateConnection', id: history.present.connections[0].id, patch: { stroke: '#ff0000' } });
	const merge = (text: string) => run(history, canvas({ kind: 'schema', schema: read(text).schema, only: ids(), seed: 'x' + ++made, at: { x: 0, y: 0 } })); assert.equal(merge(toDbml(schemaOf(history.present))), history, 'the same text changes nothing');
	const next = merge(shop.replace('Table orders {', 'Table purchases {').replaceAll('orders.id', 'purchases.id').replace('  orders\n', '  purchases\n').replace('{ orders', '{ purchases').replace('Table products { id integer [pk]\n  name text }', 'Table products { id integer [pk]\n  title text }\nTable stores {\n id int [pk]\n}').replace('  total numeric(10,2) [default: 0]\n', ''));
	const purchases = called(next, 'purchases'); assert.equal(purchases.id, orders.id, 'a renamed table is the same table'); assert.deepEqual(purchases.positions.visual, at); assert.equal(column(purchases, 'status').id, column(orders, 'status').id); assert.equal(purchases.table!.columns.length, 3); assert.equal(column(called(next, 'products'), 'title').id, column(called(history, 'products'), 'name').id);
	assert.ok(next.present.connections.some(line => line.stroke === '#ff0000'), 'a relation keeps its look'); assert.ok(called(next, 'stores')); assert.equal(next.present.connections.length, 4);
	const less = merge('Table customers {\n id int [pk]\n}'); assert.deepEqual(less.present.items.filter(item => item.table).map(item => item.text), ['customers']); assert.equal(less.present.connections.length, 0); assert.deepEqual(run(less, { type: 'undo' }).present, history.present);
	const tidy = run(history, canvas({ kind: 'tidyTables', ids: ids() })); assert.notDeepEqual(called(tidy, 'orders').positions.visual, at); assert.equal(run(tidy, canvas({ kind: 'tidyTables', ids: ids() })).present, tidy.present);
});

test('edits, names and damaged data', () => {
	const orders = parseTable({ columns: [{ id: 'a', name: ' id ', type: 'int', pk: true, extra: 1 }, { id: 'a', name: 'twice' }, { id: 'b', name: '' }, null, { id: 'c', name: 'n', unique: 'yes', default: '  ' }], indexes: [{ columns: ['a', 'c'], unique: true }, { columns: ['zz'] }, 5], colour: 'red', show: 'some' })!;
	assert.deepEqual(orders, { columns: [{ id: 'a', name: 'id', type: 'int', pk: true }, { id: 'c', name: 'n', type: '' }], indexes: [{ columns: ['a', 'c'], unique: true }] }); assert.equal(parseTable({}), undefined); assert.equal(parseRelation({ from: ['a'], to: [] }), undefined); assert.deepEqual(parseRelation({ from: ['a'], to: ['b'], onDelete: 'drop it' }), { from: ['a'], to: ['b'] });
	assert.equal(editTable(orders, { op: 'column', id: 'a', patch: { name: 'id' } }), undefined); assert.equal(editTable(orders, { op: 'column', id: 'a', patch: { name: ' ' } }), undefined); assert.deepEqual(editTable(orders, { op: 'remove', id: 'c' }), { columns: [{ id: 'a', name: 'id', type: 'int', pk: true }] }); assert.deepEqual(relationHeads(orders, { from: ['a'], to: ['x'] }), { startHead: 'zero-one', endHead: 'only-one' });
	assert.deepEqual(['customers', 'categories', 'addresses', 'status', 'boxes', 'bus', 'sales.people', 'houses', 'purchases'].map(singular), ['customer', 'category', 'address', 'status', 'box', 'bus', 'people', 'house', 'purchase']); const some = [{ id: '1', name: 'createdAt', type: '' }]; assert.equal(keyName('Customers', 'id', some), 'customerId'); assert.equal(keyName('customers', 'id', []), 'customer_id'); assert.equal(keyName('customers', 'customer_id', []), 'customer_id'); assert.equal(keyName('users', 'id', [{ id: '1', name: 'user_id', type: '' }]), 'user_id_2');
});

test('a table keeps its shape, and its header takes the fill colour, also of several at once', () => {
	const kanban = { columns: [], cards: [] }; const start = drawn(shop).present; const [first, second] = start.items.filter(item => item.table); const note = parseItem({ ...first, id: 'note', kind: 'note', shape: undefined, table: undefined, text: 'Check' })!; const board = { ...first, id: 'board', table: undefined, kanban } as BoardItem;
	const design = { ...start, items: [...start.items, note, board] }; const run = (command: Extract<Action, { type: 'canvas' }>['command']) => historyReducer(createHistory(design), { type: 'canvas', command }).present;
	const turned = run({ kind: 'convertItem', ids: [first.id, 'note', 'board'], targetKind: 'shape', shape: 'diamond' }); const of = (from: Architecture, id: string) => from.items.find(item => item.id === id)!;
	assert.deepEqual(of(turned, first.id), first); assert.deepEqual(of(turned, 'board'), board); assert.equal(of(turned, 'note').shape, 'diamond'); assert.deepEqual(run({ kind: 'convertItem', ids: [first.id], targetKind: 'note' }), design);
	const styled = run({ kind: 'style', ids: [first.id, second.id], patch: { fill: '#ffd43b', bold: true } }); assert.deepEqual([first, second].map(item => of(styled, item.id)), [first, second].map(item => ({ ...item, table: { ...item.table, colour: '#ffd43b' } })));
	assert.deepEqual(run({ kind: 'style', ids: [first.id], patch: { fill: 'transparent' } }), design, 'a header always has a colour'); assert.equal(headerTextColor('#ffd43b'), '#1d2233'); assert.equal(headerTextColor('#0f9d8a'), '#ffffff');
});

test('pictures and pages show tables too', () => {
	const history = drawn(shop); const plain = withPlainTables(history.present); assert.ok(plain.items.every(item => !item.table)); assert.ok(plain.items.some(item => item.text === 'PK id')); assert.ok(plain.items.some(item => item.text === 'FK customer_id')); assert.ok(history.present.connections.every(line => plain.items.some(item => item.id === endpointElementId(line.source))));
	const page = schemaMarkdown(schemaOf(history.present)); assert.match(page, /^```mermaid\nerDiagram/); assert.match(page, /\| customer_id \| integer \| Points at customers\.id \| No \|/); assert.equal(writeSchema(schemaOf(history.present), 'dbml'), toDbml(read(shop).schema));
});
