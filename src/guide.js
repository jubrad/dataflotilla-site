// Lessons load ordinary SQL into the editor. Only Run SQL changes the database.
export const lessons = [
  {
    title:'Create a table',
    text:'Each shipment has an ID, destination and crate count. Run SQL to create the table. The primary key prevents duplicate shipment IDs.',
    sql:`CREATE TABLE cargo (
  id BIGINT PRIMARY KEY,
  port TEXT NOT NULL,
  crates BIGINT NOT NULL
);`,
  },
  {
    title:'Log three arrivals',
    text:'Insert two shipments for Oslo and one for Lima. One statement commits all three rows together and advances the database to a new epoch.',
    sql:`INSERT INTO cargo VALUES
  (1, 'Oslo', 12),
  (2, 'Oslo', 5),
  (3, 'Lima', 9);`,
  },
  {
    title:'Read a snapshot',
    text:'Group shipments by port. Expect 17 crates in Oslo and 9 in Lima. A SELECT computes its answer once, at the current epoch.',
    sql:`SELECT port, SUM(crates) AS total
FROM cargo
GROUP BY port
ORDER BY total DESC;`,
  },
  {
    title:'Keep totals live',
    text:'Save the same aggregation as an unordered materialized view. Changes subscribes to the view and shows its initial rows. Each +1 adds one copy.',
    sql:`CREATE MATERIALIZED VIEW by_port AS
SELECT port, SUM(crates) AS total
FROM cargo
GROUP BY port;`,
  },
  {
    title:'Correct a shipment',
    text:'Shipment 2 held 9 crates. Watch Changes retract Oslo’s old total of 17 and insert 21 in the same epoch. Lima stays unchanged.',
    sql:`UPDATE cargo
SET crates = 9
WHERE id = 2;`,
  },
  {
    title:'Chain two views',
    text:'Read the live totals from a second view. Only Oslo has at least 20 crates. Changes follows the newest view. Use its menu to switch views.',
    sql:`CREATE MATERIALIZED VIEW busy_ports AS
SELECT port, total
FROM by_port
WHERE total >= 20;`,
  },
  {
    title:'Cancel an arrival',
    text:'Delete shipment 1. Oslo drops to 9 crates and leaves busy_ports. Look for a −1 with no replacement. Both views processed the same write.',
    sql:`DELETE FROM cargo
WHERE id = 1;`,
  },
  {
    title:'Check the result',
    text:'Read the first view again. Both ports now have 9 crates. After the guide, try adding 12 crates to Lima and watch busy_ports gain a row.',
    sql:`SELECT * FROM by_port
ORDER BY port;`,
  },
];

const total = 'SELECT COUNT(*), SUM(crates) AS total\nFROM orders\nWHERE port_id BETWEEN 10 AND 12;';
export const ranges = [
  {title:'Compare two query paths',text:'Run SQL to create an orders table. We’ll ask two questions about the same three ports and compare how the engine answers them.',
    sql:'CREATE TABLE orders (port_id BIGINT, crates BIGINT);'},
  {title:'Load 64 orders',text:'Run this insert. Each port gets one order. The orders for ports 10, 11 and 12 carry 11, 12 and 13 crates.',
    sql:'INSERT INTO orders VALUES\n'+Array.from({length:64},(_,i)=>'('+i+', '+(i+1)+')').join(', ')+';'},
  {title:'Get one total',text:'Run SQL and choose Query path. The engine builds an index and counts 3 orders and 36 crates directly, without starting a graph.',sql:total},
  {title:'Run the same query',text:'The data hasn’t changed. Run SQL again and open Query path. This time the engine can reuse the sorted index.',sql:total},
  {title:'Group by port',text:'Run SQL to get one total per port. The same index finds three orders. A temporary DDIR graph groups them. Check Query path to see both steps.',
    sql:'SELECT port_id, SUM(crates) AS total\nFROM orders\nWHERE port_id BETWEEN 10 AND 12\nGROUP BY port_id;'},
];
