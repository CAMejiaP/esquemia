import { expect, test } from 'vitest';
import { revisarTuberia } from '../src/revisar/mongo.ts';

/** Las acepta MongoDB 8.0. */
const BUENAS = [
  '[{ $project: { t: { $cond: [ { $gt: ["$a", 1] }, 1, 0 ] } } }]',
  '[{ $project: { t: { $cond: { if: "$a", then: 1, else: 0 } } } }]',
  '[{ $project: { y: { $year: { date: "$f", timezone: "UTC" } }, m: { $month: ["$f"] }, d: { $dayOfMonth: "$f" } } }]',
  '[{ $project: { n: { $concat: ["$n", " ", { $toString: "$a" }] }, s: { $size: { $ifNull: ["$l", []] } } } }]',
  '[{ $lookup: { from: "x", localField: "a", foreignField: "b", as: "r" } }, { $unwind: { path: "$r", preserveNullAndEmptyArrays: true } }]',
  '[{ $lookup: { from: "x", let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $eq: ["$a", "$$id"] } } }], as: "r" } }]',
  '[{ $group: { _id: { y: { $year: "$f" } }, n: { $sum: 1 }, t: { $sum: { $multiply: ["$a", "$b"] } }, u: { $addToSet: "$c" }, p: { $push: "$$ROOT" }, c: { $count: {} } } }]',
  '[{ $project: { a: 1, b: "$c.d", "e.f": 1, _id: 0 } }]',
  '[{ $project: { a: 0, "b.c": 0 } }]',
  '[{ $project: { _id: 0, a: { $filter: { input: "$l", as: "x", cond: { $gt: ["$$x.p", 2] } } } } }]',
  '[{ $project: { a: { $map: { input: "$l", in: { $add: ["$$this", 1] } } }, s: { $reduce: { input: "$l", initialValue: 0, in: { $add: ["$$value", "$$this"] } } } } }]',
  '[{ $project: { a: { $let: { vars: { t: 1, d: { $add: ["$a", 1] } }, in: { $multiply: ["$$t", "$$d"] } } } } }]',
  '[{ $match: { a: { $gte: 1, $lt: 5 }, n: /x/i, $or: [{ b: 1 }, { c: { $exists: false } }], l: { $elemMatch: { p: 1 } }, d: { $not: { $gt: 2 } }, q: { $regex: "a", $options: "i" } } }]',
  '[{ $match: { f: { $gte: ISODate("2024-01-01") }, c: { $in: ["a", "b"] }, x: null, y: { z: 1 } } }]',
  '[{ $sort: { a: -1, b: 1 } }, { $skip: 0 }, { $limit: 5 }]',
  '[{ $set: { a: { $round: ["$b", 2] }, c: "$$NOW", d: { $trunc: "$b" }, e: "$$REMOVE" } }, { $unset: ["a", "b"] }, { $unset: "x" }]',
  '[{ $addFields: { "x.y": 1, z: { a: 1, b: "$c" }, k: [1, "$a"], s: { $substr: ["$n", 0, 2] }, dt: { $dateToString: { format: "%Y", date: "$f" } } } }]',
  '[{ $facet: { a: [{ $count: "n" }], b: [{ $sortByCount: "$c" }] } }]',
  '[{ $bucket: { groupBy: "$a", boundaries: [0, 10], default: "o", output: { n: { $sum: 1 } } } }]',
  '[{ $bucketAuto: { groupBy: "$a", buckets: 3 } }]',
  '[{ $replaceRoot: { newRoot: { $mergeObjects: ["$$ROOT", { a: 1 }] } } }]',
  '[{ $replaceWith: { $mergeObjects: [{ a: 1 }, "$x"] } }]',
  '[{ $unionWith: "otra" }, { $unionWith: { coll: "o2", pipeline: [{ $project: { a: 1 } }] } }]',
  '[{ $graphLookup: { from: "c", startWith: "$p", connectFromField: "p", connectToField: "_id", as: "j" } }]',
  '[{ $setWindowFields: { partitionBy: "$c", sortBy: { a: 1 }, output: { r: { $rank: {} }, s: { $sum: "$a", window: { documents: ["unbounded", "current"] } }, g: { $shift: { output: "$a", by: -1, default: null } } } } }]',
  '[{ $project: { x: { $switch: { branches: [{ case: { $eq: ["$a", 1] }, then: "u" }], default: "o" } }, y: { $in: ["$a", [1, 2]] }, z: { $arrayElemAt: ["$l", 0] }, w: { $dateDiff: { startDate: "$f", endDate: "$$NOW", unit: "day" } } } }]',
  '[{ $project: { x: { $first: "$l" }, y: { $max: "$l" }, z: { $avg: ["$a", "$b"] }, s: { $sum: "$l.p" }, sl: { $slice: ["$l", 2] }, o: { $objectToArray: "$o" }, n: { $not: ["$a"] }, m: { $not: "$a" } } }]',
  '[{ $project: { x: { $abs: -5 }, y: { $toDate: "$f" }, z: { $toInt: "5" }, d: { $divide: ["$a", 100] }, t: { $type: "$a" }, sp: { $split: ["a-b", "-"] } } }]',
  '[{ $match: { $expr: { $and: [{ $gt: ["$a", 0] }, { $ne: ["$b", null] }] } } }, { $sample: { size: 3 } }]',
  '[]',
  '[{ $redact: { $cond: { if: { $eq: ["$a", 1] }, then: "$$PRUNE", else: "$$DESCEND" } } }]',
  '[{ $project: { a: { $literal: "$1" }, b: { $literal: { $x: 1 } }, c: { $getField: "a" }, d: { $getField: { field: "a", input: "$$ROOT" } } } }]',
  '[{ $group: { _id: "$a", t: { $topN: { n: 3, sortBy: { a: -1 }, output: ["$b", "$c"] } }, f: { $firstN: { input: "$b", n: 2 } }, d: { $stdDevPop: "$a" }, me: { $median: { input: "$a", method: "approximate" } } } }]',
  '[{ $densify: { field: "a", range: { step: 1, bounds: "full" } } }, { $fill: { sortBy: { a: 1 }, output: { b: { method: "linear" }, c: { value: 0 } } } }]',
  '[{ $project: { r: { $regexMatch: { input: "$n", regex: /a/, options: "i" } }, rp: { $replaceAll: { input: "$n", find: "a", replacement: "b" } }, tr: { $trim: { input: "$n" } }, z: { $zip: { inputs: ["$l", "$l"] } }, rg: { $range: [0, 5] }, dt: { $dateTrunc: { date: "$f", unit: "month" } }, da: { $dateAdd: { startDate: "$f", unit: "day", amount: 3 } } } }]',
];

/** MongoDB 8.0 las rechaza, y qué se dice de cada una. */
const MALAS: [string, string[]][] = [
  [
    '[{ $group: { _id: null, m: { $first: "$a" }, x: { $max: ["$a", 1] } } }]',
    ['$max no lleva esa cantidad de valores'],
  ],
  [
    '[{ $match: {} }, { $project: { "a": { "b": 1 } , l: { $slice: ["$l", 1, 2] }, el: { $elemMatch: 1 } } }]',
    ['MongoDB no tiene el operador $elemMatch'],
  ],
  [
    '[{ $group: { _id: "$a", t: { $top: { n: 1 , sortBy: { a: 1 }, output: "$b" } } } }]',
    ['$top no recibe n'],
  ],
  ['[{ $project: { a: 1, b: 0 } }]', ['$project no puede dejar unos campos y quitar otros']],
  ['[{ $project: { a: "$$foo" } }]', ['No hay una variable $$foo']],
  ['[{ $mach: { a: 1 } }]', ['MongoDB no tiene el paso $mach']],
  ['[{ $match: { a: { $gte1: 1 } } }]', ['MongoDB no tiene el operador $gte1']],
  ['[{ $group: { n: { $sum: 1 } } }]', ['A $group le falta _id']],
  ['[{ $group: { _id: null, n: "$a" } }]', ['n necesita una operación que junte valores']],
  ['[{ $limit: "10" }]', ['$limit lleva un número']],
  [
    '[{ $lookup: { from: "x", as: "r", localFeld: "a", foreignField: "b" } }]',
    ['A $lookup le falta localField', '$lookup no recibe localFeld'],
  ],
  ['[{ $match: {}, $limit: 1 }]', ['Cada paso lleva una sola operación, como { $match: { … } }']],
  ['[{ $unwind: "a" }]', ['$unwind lleva el nombre de una lista, con $ al principio']],
  ['[{ $sort: { a: 2 } }]', ['El orden de a es 1 o -1']],
  ['[{ $project: { a: { $divide: ["$a"] } } }]', ['$divide no lleva esa cantidad de valores']],
  [
    '[{ $project: { a: { $map: { input: "$l", as: "x", in: "$$y" } } } }]',
    ['No hay una variable $$y'],
  ],
];

test.each(BUENAS)('no se queja de %s', (tuberia) => {
  expect(revisarTuberia(tuberia)).toEqual([]);
});
test.each(MALAS)('dice qué está mal en %s', (tuberia, dichos) => {
  expect(revisarTuberia(tuberia).map((x) => x.que)).toEqual(dichos);
});
