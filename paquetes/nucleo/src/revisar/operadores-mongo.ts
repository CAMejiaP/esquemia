/**
 * Los pasos y operadores de MongoDB, y qué recibe cada uno. Sale de las definiciones que publica
 * MongoDB en https://github.com/mongodb/mql-specifications, con licencia Apache-2.0. Aquí van
 * resumidas: `?` es opcional, `*` son varios y `+` va en el mismo objeto.
 */

export const PASOS = `
$addFields single expression*:expression
$bucket object groupBy:expression boundaries:array default?:expression output?:object
$bucketAuto object groupBy:expression buckets:int output?:object granularity?:granularity
$changeStream object allChangesForCluster?:bool fullDocument?:fullDocument fullDocumentBeforeChange?:fullDocumentBeforeChange resumeAfter?:int showExpandedEvents?:bool startAfter?:object startAtOperationTime?:timestamp
$changeStreamSplitLargeEvent object
$collStats object latencyStats?:object storageStats?:object count?:object queryExecStats?:object
$count single field:string
$currentOp object allUsers?:bool idleConnections?:bool idleCursors?:bool idleSessions?:bool localOps?:bool
$densify object field:string partitionByFields?:array range:range
$documents single documents:resolvesToArray
$facet single facet*:pipeline
$fill object partitionBy?:object|string partitionByFields?:array sortBy?:sortBy output:object
$geoNear object distanceField?:string distanceMultiplier?:number includeLocs?:string key?:string maxDistance?:resolvesToNumber minDistance?:resolvesToNumber near:geoPoint|resolvesToObject query?:query spherical?:bool
$graphLookup object from:string startWith:expression|array connectFromField:string connectToField:string as:string maxDepth?:int depthField?:string restrictSearchWithMatch?:query
$group object _id:expression field*+:accumulator
$indexStats object
$limit single limit:int
$listLocalSessions object users?:array allUsers?:bool
$listSampledQueries object namespace?:string
$listSearchIndexes object id?:string name?:string
$listSessions object users?:array allUsers?:bool
$lookup object from?:string localField?:string foreignField?:string let?:object pipeline?:pipeline as:string
$match single query:query
$merge object into:string|outCollection on?:string|array let?:object whenMatched?:whenMatched|updatePipeline whenNotMatched?:whenNotMatched
$out object coll:string db?:string timeseries?:object
$planCacheStats object
$project single specification*:expression
$rankFusion object input:object combination?:object scoreDetails?:bool
$redact single expression:expression
$replaceRoot object newRoot:resolvesToObject
$replaceWith single expression:resolvesToObject
$rerank object model:string query:object path:string|array numDocsToRerank:int
$sample object size:int
$score object score:expression normalization?:scoreNormalization weight?:expression scoreDetails?:bool
$scoreFusion object input:object combination?:object scoreDetails?:bool
$search object operator+:searchOperator index?:string highlight?:object concurrent?:bool count?:object searchAfter?:string searchBefore?:string scoreDetails?:bool sort?:object returnScope?:object returnStoredSource?:bool tracking?:object
$searchMeta object operator+:searchOperator index?:string count?:object returnScope?:object returnStoredSource?:bool
$set single field*:expression
$setWindowFields object sortBy:sortBy output:object partitionBy?:expression
$shardedDataDistribution object
$skip single skip:int
$sort single sort*:expression|sortSpec
$sortByCount single expression:expression
$unionWith object coll:string pipeline?:pipeline
$unset single field*:unprefixedFieldPath
$unwind object path:arrayFieldPath includeArrayIndex?:string preserveNullAndEmptyArrays?:bool
$vectorSearch object index:string limit:int path:string queryVector?:array|binData exact?:bool filter?:query numCandidates?:int returnStoredSource?:bool nestedOptions?:object parentFilter?:query query?:string model?:string
`;

export const EXPRESIONES = `
$abs single value:resolvesToNumber
$acos single expression:resolvesToNumber
$acosh single expression:resolvesToNumber
$add single expression*:resolvesToNumber|resolvesToDate
$allElementsTrue array expression:resolvesToArray
$and single expression*:expression|resolvesToBool|resolvesToNumber|resolvesToString|resolvesToNull
$anyElementTrue array expression:resolvesToArray
$arrayElemAt array array:resolvesToArray idx:resolvesToInt
$arrayToObject array array:resolvesToArray
$asin single expression:resolvesToNumber
$asinh single expression:resolvesToNumber
$atan single expression:resolvesToNumber
$atan2 array y:resolvesToNumber x:resolvesToNumber
$atanh single expression:resolvesToNumber
$avg single expression*:resolvesToNumber
$binarySize single expression:resolvesToString|resolvesToBinData|resolvesToNull
$bitAnd single expression*:resolvesToInt|resolvesToLong
$bitNot single expression:resolvesToInt|resolvesToLong
$bitOr single expression*:resolvesToInt|resolvesToLong
$bitXor single expression*:resolvesToInt|resolvesToLong
$bottom object sortBy:sortBy output:expression input:resolvesToArray
$bottomN object n:resolvesToInt sortBy:sortBy output:expression input:resolvesToArray
$bsonSize single object:resolvesToObject|resolvesToNull
$case object case:resolvesToBool then:expression
$ceil single expression:resolvesToNumber
$cmp array expression1:expression expression2:expression
$concat single expression*:resolvesToString
$concatArrays single array*:resolvesToArray
$cond object if:resolvesToBool then:expression else:expression
$convert object input:expression to:resolvesToString|resolvesToInt onError?:expression onNull?:expression base?:resolvesToInt
$cos single expression:resolvesToNumber
$cosh single expression:resolvesToNumber
$createObjectId object
$dateAdd object startDate:resolvesToDate|resolvesToTimestamp|resolvesToObjectId unit:timeUnit amount:resolvesToInt|resolvesToLong timezone?:resolvesToString
$dateDiff object startDate:resolvesToDate|resolvesToTimestamp|resolvesToObjectId endDate:resolvesToDate|resolvesToTimestamp|resolvesToObjectId unit:timeUnit timezone?:resolvesToString startOfWeek?:resolvesToString
$dateFromParts object year?:resolvesToNumber isoWeekYear?:resolvesToNumber month?:resolvesToNumber isoWeek?:resolvesToNumber day?:resolvesToNumber isoDayOfWeek?:resolvesToNumber hour?:resolvesToNumber minute?:resolvesToNumber second?:resolvesToNumber millisecond?:resolvesToNumber timezone?:resolvesToString
$dateFromString object dateString:resolvesToString format?:resolvesToString timezone?:resolvesToString onError?:expression onNull?:expression
$dateSubtract object startDate:resolvesToDate|resolvesToTimestamp|resolvesToObjectId unit:timeUnit amount:resolvesToInt|resolvesToLong timezone?:resolvesToString
$dateToParts object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString iso8601?:bool
$dateToString object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId format?:resolvesToString timezone?:resolvesToString onNull?:expression
$dateTrunc object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId unit:timeUnit binSize?:resolvesToNumber timezone?:resolvesToString startOfWeek?:string
$dayOfMonth object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$dayOfWeek object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$dayOfYear object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$degreesToRadians single expression:resolvesToNumber
$deserializeEJSON object input:resolvesToObject onError?:expression
$divide array dividend:resolvesToNumber divisor:resolvesToNumber
$eq array expression1:expression expression2:expression
$exp single exponent:resolvesToNumber
$filter object input:resolvesToArray as?:string arrayIndexAs?:string cond:resolvesToBool limit?:resolvesToInt
$first single expression:resolvesToArray
$firstN object n:resolvesToInt input:resolvesToArray
$floor single expression:resolvesToNumber
$function object body:javascript args:array lang:string
$getField object field:resolvesToString input?:expression
$gt array expression1:expression expression2:expression
$gte array expression1:expression expression2:expression
$hash object input:resolvesToString|resolvesToBinData|resolvesToNull algorithm:string
$hexHash object input:resolvesToString|resolvesToBinData|resolvesToNull algorithm:string
$hour object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$ifNull single expression*:expression
$in array expression:expression array:resolvesToArray
$indexOfArray array array:resolvesToArray search:expression start?:resolvesToInt end?:resolvesToInt
$indexOfBytes array string:resolvesToString substring:resolvesToString start?:resolvesToInt end?:resolvesToInt
$indexOfCP array string:resolvesToString substring:resolvesToString start?:resolvesToInt end?:resolvesToInt
$isArray array expression:expression
$isNumber single expression:expression
$isoDayOfWeek object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$isoWeek object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$isoWeekYear object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$last single expression:resolvesToArray
$lastN object n:resolvesToInt input:resolvesToArray
$let object vars:expressionMap in:expression
$literal single value:any
$ln single number:resolvesToNumber
$log array number:resolvesToNumber base:resolvesToNumber
$log10 single number:resolvesToNumber
$lt array expression1:expression expression2:expression
$lte array expression1:expression expression2:expression
$ltrim object input:resolvesToString chars?:resolvesToString
$map object input:resolvesToArray as?:string arrayIndexAs?:string in:expression
$max single expression*:expression
$maxN object input:resolvesToArray n:resolvesToInt
$median object input:resolvesToNumber|array method:accumulatorPercentile
$mergeObjects single document*:resolvesToObject
$meta single keyword:string
$millisecond object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$min single expression*:expression
$minN object input:resolvesToArray n:resolvesToInt
$minute object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$mod array dividend:resolvesToNumber divisor:resolvesToNumber
$month object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$multiply single expression*:resolvesToNumber
$ne array expression1:expression expression2:expression
$not array expression:expression|resolvesToBool
$objectToArray single object:resolvesToObject
$or single expression*:expression|resolvesToBool
$percentile object input:resolvesToNumber|array p:resolvesToArray method:accumulatorPercentile
$pow array number:resolvesToNumber exponent:resolvesToNumber
$radiansToDegrees single expression:resolvesToNumber
$rand object
$range array start:resolvesToInt end:resolvesToInt step?:resolvesToInt
$reduce object input:resolvesToArray initialValue:expression in:expression|expressionMap as?:string valueAs?:string arrayIndexAs?:string
$regexFind object input:resolvesToString regex:resolvesToString|regex options?:string
$regexFindAll object input:resolvesToString regex:resolvesToString|regex options?:string
$regexMatch object input:resolvesToString regex:resolvesToString|regex options?:string
$replaceAll object input:resolvesToString|resolvesToNull find:resolvesToString|resolvesToNull|resolvesToRegex replacement:resolvesToString|resolvesToNull
$replaceOne object input:resolvesToString|resolvesToNull find:resolvesToString|resolvesToNull|resolvesToRegex replacement:resolvesToString|resolvesToNull
$reverseArray single expression:resolvesToArray
$round array number:resolvesToNumber place?:resolvesToInt
$rtrim object input:resolvesToString chars?:resolvesToString
$second object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$serializeEJSON object input:expression relaxed?:resolvesToBool onError?:expression
$setDifference array expression1:resolvesToArray expression2:resolvesToArray
$setEquals single expression*:resolvesToArray
$setField object field:resolvesToString input:resolvesToObject value:expression
$setIntersection single expression*:resolvesToArray
$setIsSubset array expression1:resolvesToArray expression2:resolvesToArray
$setUnion single expression*:resolvesToArray
$sigmoid single expression:resolvesToNumber
$similarityCosine object vectors:resolvesToArray score?:bool
$similarityDotProduct object vectors:resolvesToArray score?:bool
$similarityEuclidean object vectors:resolvesToArray score?:bool
$sin single expression:resolvesToNumber
$sinh single expression:resolvesToNumber
$size single expression:resolvesToArray
$slice array expression:resolvesToArray position?:resolvesToInt n:resolvesToInt
$sortArray object input:resolvesToArray sortBy:int|sortSpec|sortBy
$split array string:resolvesToString delimiter:resolvesToString|resolvesToRegex
$sqrt single number:resolvesToNumber
$stdDevPop single expression*:resolvesToNumber
$stdDevSamp single expression*:resolvesToNumber
$strLenBytes single expression:resolvesToString
$strLenCP single expression:resolvesToString
$strcasecmp array expression1:resolvesToString expression2:resolvesToString
$substr array string:resolvesToString start:resolvesToInt length:resolvesToInt
$substrBytes array string:resolvesToString start:resolvesToInt length:resolvesToInt
$substrCP array string:resolvesToString start:resolvesToInt length:resolvesToInt
$subtract array expression1:resolvesToNumber|resolvesToDate expression2:resolvesToNumber|resolvesToDate
$subtype single expression:resolvesToBinData
$sum single expression*:resolvesToNumber|resolvesToArray
$switch object branches:array default?:expression
$tan single expression:resolvesToNumber
$tanh single expression:resolvesToNumber
$toArray single expression:expression
$toBool single expression:expression
$toDate single expression:expression
$toDecimal single expression:expression
$toDouble single expression:expression
$toHashedIndexKey single value:expression
$toInt single expression:expression
$toLong single expression:expression
$toLower single expression:resolvesToString
$toObject single expression:expression
$toObjectId single expression:expression
$toString single expression:expression
$toUpper single expression:resolvesToString
$top object sortBy:sortBy output:expression input:resolvesToArray
$topN object n:resolvesToInt sortBy:sortBy output:expression input:resolvesToArray
$trim object input:resolvesToString chars?:resolvesToString
$trunc array number:resolvesToNumber place?:resolvesToInt
$tsIncrement single expression:resolvesToTimestamp
$tsSecond single expression:resolvesToTimestamp
$type single expression:expression
$unsetField object field:resolvesToString input:resolvesToObject
$week object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$year object date:resolvesToDate|resolvesToTimestamp|resolvesToObjectId timezone?:resolvesToString
$zip object inputs:resolvesToArray useLongestLength?:bool defaults?:array
`;

export const ACUMULADORES = `
$accumulator object init:javascript initArgs?:resolvesToArray accumulate:javascript accumulateArgs:resolvesToArray merge:javascript finalize?:javascript lang:string
$addToSet single expression:expression
$avg single expression:resolvesToNumber
$bottom object sortBy:sortBy output:expression
$bottomN object n:resolvesToInt sortBy:sortBy output:expression
$concatArrays single array*:resolvesToArray
$count object
$covariancePop array expression1:resolvesToNumber expression2:resolvesToNumber
$covarianceSamp array expression1:resolvesToNumber expression2:resolvesToNumber
$denseRank object
$derivative object input:resolvesToNumber|resolvesToDate unit?:timeUnit
$documentNumber object
$expMovingAvg object input:resolvesToNumber N?:int alpha?:double
$first single expression:expression
$firstN object input:expression n:resolvesToInt
$integral object input:resolvesToNumber|resolvesToDate unit?:timeUnit
$last single expression:expression
$lastN object input:resolvesToArray n:resolvesToInt
$linearFill single expression:resolvesToNumber
$locf single expression:expression
$max single expression:expression
$maxN object input:resolvesToArray n:resolvesToInt
$median object input:resolvesToNumber method:accumulatorPercentile
$mergeObjects single document:resolvesToObject
$min single expression:expression
$minMaxScaler object input:resolvesToNumber min?:number max?:number
$minN object input:resolvesToArray n:resolvesToInt
$percentile object input:resolvesToNumber p:resolvesToArray method:accumulatorPercentile
$push single expression:expression
$rank object
$setUnion single array*:resolvesToArray
$shift object output:expression by:int default:expression
$stdDevPop single expression:resolvesToNumber
$stdDevSamp single expression:resolvesToNumber
$sum single expression:resolvesToNumber
$top object sortBy:sortBy output:expression
$topN object n:resolvesToInt sortBy:sortBy output:expression
`;

export const FILTROS = `
$all single value*:fieldQuery
$and single queries*:query
$bitsAllClear single bitmask:int|binData|array
$bitsAllSet single bitmask:int|binData|array
$bitsAnyClear single bitmask:int|binData|array
$bitsAnySet single bitmask:int|binData|array
$box single value:array
$center single value:array
$centerSphere single value:array
$comment single comment:string
$elemMatch single query:query|fieldQuery
$eq single value:any
$exists single exists:bool
$expr single expression:expression
$geoIntersects object geometry+:geometry
$geoWithin object geometry+:geometry
$geometry object type:string coordinates:array crs?:object
$gt single value:any
$gte single value:any
$in single value:array
$jsonSchema single schema:object
$lt single value:any
$lte single value:any
$maxDistance single value:number
$minDistance single value:int|double
$mod array divisor:number remainder:number
$ne single value:any
$near object geometry+:geometry $maxDistance?:number $minDistance?:number
$nearSphere object geometry+:geometry $maxDistance?:number $minDistance?:number
$nin single value:array
$nor single queries*:query
$not single expression:fieldQuery
$or single queries*:query
$polygon single points:array
$rand object
$regex single regex:regex
$sampleRate single rate:resolvesToDouble
$size single value:int
$text object $search:string $language?:string $caseSensitive?:bool $diacriticSensitive?:bool
$type single type*:int|string
$where single function:javascript
`;
