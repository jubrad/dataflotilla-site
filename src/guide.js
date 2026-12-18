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
