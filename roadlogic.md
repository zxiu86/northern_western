# Road Logic Guide (`roadlogic.md`)

دليل ربط أي عنصر متحرك (سيارة، مركبة، دورية، باص، قافلة) بشبكة نقاط الطرق في عالم **مدينة النهر** وجعله يسير عليها بدقة وسلاسة.

---

## 1. دور ملف الطريق (`src/world/RoadNetwork.ts`)

ملف `RoadNetwork.ts` مستقل تماماً عن Three.js وعن منطق العناصر، ويعمل **كمزود نقاط جاهز دائماً**:

### ما يفعله:
1. **يضع نقطة كل 10 أمتار** (`ROAD_POINT_SPACING_METERS = 10`) على كل شوارع مدينة النهر الجنوبية والدوارات والجسر الرئيسي (`bridge-center`) والطريق الدولي السريع في الضفة الشمالية (`north-international-highway`).
2. **يربط النقاط ببعضها**: كل نقطة تعرف النقاط التي قبلها (`prevIds`)، والتي أمامها (`nextIds`)، وكل جيرانها المتصلين (`neighborIds`).
3. **يوحّد التقاطعات**: أينما يلتقي شارعان أو يتقاطعان، أو يتصل شارع بدوار أو جسر، يدمجهم في **نقطة تقاطع واحدة** (`isIntersection: true`, `roadIds: [...]`).
4. **يجهز 3 دوال للاستدعاء فقط**:
   - `getNearestPoint(x, z)` — أعطني أقرب نقطة لمكاني.
   - `findShortestPointPath(fromPointId, toPointId)` — أعطني طريقاً من هذه النقطة إلى تلك النقطة **بأقل عدد من النقاط**.
   - `getRoadPoints(roadId)` — أعطني كل النقاط الخاصة بهذا الشارع بالترتيب.
5. **يبقي كل النقاط جاهزة مسبقاً** عند بدء التشغيل دون أي حسابات ثقيلة أثناء حركة المركبات.

### ما لا يفعله:
- لا يحرّك أي مركبة.
- لا يحسب سرعة أو دوران أو توجيه مركبة.
- لا يقرر أين تذهب المركبة.
- لا يبني أي مجسم ثلاثي الأبعاد في العالم.

---

## 2. شكل النقطة (`RoadPoint`)

```ts
export interface RoadPoint {
  readonly id: string;            // معرّف فريد مثل "rp-0042"
  readonly x: number;             // الموقع X بالمتر
  readonly y: number;             // ارتفاع سطح الشارع أو الجسر بالمتر
  readonly z: number;             // الموقع Z بالمتر
  readonly roadId: string;        // اسم الشارع الأساسي
  readonly roadIds: readonly string[]; // جميع الشوارع الملتقية عند هذه النقطة
  readonly tier: 'highway' | 'arterial' | 'secondary' | 'local' | 'roundabout' | 'bridge';
  readonly isIntersection: boolean; // true إذا كانت نقطة تقاطع بين أكثر من طريق
  readonly prevIds: readonly string[];     // النقاط التي خلفها
  readonly nextIds: readonly string[];     // النقاط التي أمامها
  readonly neighborIds: readonly string[]; // جميع النقاط المرتبطة مباشرة
}
```

---

## 3. الدوال الثلاث الجاهزة للاستدعاء

يمكن استيرادها من `src/world/RoadNetwork` (خفيفة بدون Three.js) أو من `src/world/Roads`:

```ts
import {
  getNearestPoint,
  findShortestPointPath,
  getRoadPoints,
} from '../../world/RoadNetwork';
```

### 1) أقرب نقطة لمكانك
```ts
const startPoint = getNearestPoint(worldX, worldZ);
```

### 2) طريق من نقطة لنقطة بأقل نقاط
```ts
const goalPoint = getNearestPoint(targetX, targetZ);
const path = findShortestPointPath(startPoint.id, goalPoint.id);
// النتيجة: RoadPoint[] مرتبة من البداية إلى النهاية (تتضمن الجسر الرئيسي والدوارات والطريق الدولي عند الحاجة)
```

### 3) جميع نقاط شارع معين
```ts
const boulevardPoints = getRoadPoints('south-corniche-boulevard');
```

> **ملاحظة معرّفات الطرق والجسر والدوارات في العالم:**
> - **الجسر الوحيد:** `'bridge-center'`
> - **الطريق الدولي السريع (الضفة الشمالية):** `'north-international-highway'`
> - **الشوارع الرئيسية الجنوبية:** `'south-main-bridge-approach'`, `'south-civic-spine'`, `'south-corniche-boulevard'`, `'south-outer-crescent'`
> - **الطرق المجمّعة الجنوبية:** `'south-west-harbor-collector'`, `'south-mid-cross-west'`, `'south-mid-cross-east'`, `'south-east-garden-collector'`, `'south-west-park-collector'`, `'south-east-terrace-collector'`, `'south-central-crescent-arc'`
> - **الشوارع المحلية المنحنية:** `'south-west-cove-lane'`, `'south-garden-west-lane'`, `'south-garden-east-lane'`, `'south-east-cove-lane'`, `'south-harbor-meadow-lane'`, `'south-meadow-south-arc'`, `'south-east-orchard-lane'`
> - **الدوارات (4 دوارات في مدينة النهر):** `'south-gateway-roundabout'`, `'south-west-harbor-hub'`, `'south-civic-mid-hub'`, `'south-east-garden-hub'`

---

## 4. كيف تربط عنصر مركبة وتمشيه على النقاط؟

### القاعدة الأساسية في المحرك (`River City World Engine`):
- كل عنصر يُركّب عند `placement.position` (في إحداثيات العالم)، ويُحرّك جسمه الداخلي بالنسبة لنقطة الأصل، **أو** يستخدم `getNearestPoint` لتحويل إحداثيات المسار العالمية `(pt.x, pt.y, pt.z)` إلى إحداثيات محلية نسبةً لـ `ctx.placement.position` و `ctx.placement.rotationY`.
- إذا كان العنصر يتحرك بحرية عبر شوارع العالم من `placement`:

```ts
function worldToLocalOffset(
  worldPt: { x: number; y: number; z: number },
  origin: { x: number; y: number; z: number },
  originYaw: number
): { x: number; y: number; z: number } {
  const dx = worldPt.x - origin.x;
  const dz = worldPt.z - origin.z;
  const cos = Math.cos(-originYaw);
  const sin = Math.sin(-originYaw);
  return {
    x: dx * cos - dz * sin,
    y: worldPt.y - origin.y,
    z: dx * sin + dz * cos,
  };
}
```

### الخطوات العملية داخل أي عنصر مركبة (`ElementInstance`):

1. **عند `build(ctx)` أو تهيئة المسار:**
   - حدد نقطة البداية:
     ```ts
     const startPt = getNearestPoint(ctx.placement.position.x, ctx.placement.position.z);
     ```
   - حدد نقطة الهدف (مثلاً دوار أو شارع آخر أو الطريق الدولي):
     ```ts
     const endPt = getNearestPoint(targetWorldX, targetWorldZ);
     ```
   - احصل على المسار بأقل عدد من النقاط:
     ```ts
     const route = findShortestPointPath(startPt.id, endPt.id);
     ```
   - أو خذ شارعاً محدداً مباشرة:
     ```ts
     const route = getRoadPoints('south-mid-cross-west');
     ```

2. **لجعل المسار متواصلاً (ذهاب وعودة أو حلقة مغلقة):**
   - ذهاب وعودة:
     ```ts
     const fullLoop = [...route, ...route.slice(0, -1).reverse()];
     ```
   - أو عند الوصول للنقطة الأخيرة (`endPt`), احسب طريقاً جديداً لهدف جديد باستخدام `findShortestPointPath(endPt.id, nextTargetPt.id)`.

3. **تحريك المركبة بسلاسة بين النقاط داخل `update` و `evaluateAt`:**

```ts
import * as THREE from 'three';
import {
  RoadPoint,
  findShortestPointPath,
  getNearestPoint,
} from '../../world/RoadNetwork';

interface PathSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

// حساب المسافة التراكمية على طول النقاط ليكون السير بسرعة ثابتة (متر/ثانية)
function buildDistanceTable(route: RoadPoint[]): number[] {
  const dists = [0];
  for (let i = 1; i < route.length; i++) {
    const step = Math.hypot(
      route[i].x - route[i - 1].x,
      route[i].z - route[i - 1].z
    );
    dists.push(dists[i - 1] + step);
  }
  return dists;
}

function sampleAlongRoute(
  route: RoadPoint[],
  cumDist: number[],
  distanceMeters: number
): PathSample {
  const totalLen = cumDist[cumDist.length - 1] || 1;
  const d = ((distanceMeters % totalLen) + totalLen) % totalLen;

  let seg = 0;
  while (seg < cumDist.length - 2 && cumDist[seg + 1] < d) {
    seg++;
  }

  const segStart = cumDist[seg];
  const segEnd = cumDist[seg + 1];
  const t = segEnd > segStart ? (d - segStart) / (segEnd - segStart) : 0;

  const a = route[seg];
  const b = route[seg + 1];

  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const z = a.z + (b.z - a.z) * t;
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);

  return { x, y, z, yaw };
}
```

4. **تطبيق الموقع والاتجاه على المجسم (`THREE.Group`) في إحداثيات العنصر المحلية:**

```ts
const SPEED_METERS_PER_SEC = 12; // سرعة المركبة م/ث

function applyVehicleTransformAtTime(
  vehicleMesh: THREE.Object3D,
  route: RoadPoint[],
  cumDist: number[],
  timeSeconds: number,
  placementPos: { x: number; y: number; z: number },
  placementYaw: number
) {
  if (route.length < 2) return;
  const s = sampleAlongRoute(route, cumDist, timeSeconds * SPEED_METERS_PER_SEC);

  const dx = s.x - placementPos.x;
  const dz = s.z - placementPos.z;
  const cos = Math.cos(-placementYaw);
  const sin = Math.sin(-placementYaw);

  vehicleMesh.position.set(
    dx * cos - dz * sin,
    s.y - placementPos.y,
    dx * sin + dz * cos
  );
  vehicleMesh.rotation.y = s.yaw - placementYaw;
}
```

> **تلميح مهم للتصدير والفيديو (`evaluateAt`):**
> استخدام `sampleAlongRoute(..., elapsed * speed)` داخل كل من `update(delta, elapsed)` و `evaluateAt(timeSeconds)` يضمن تطابق حركة المركبة في العرض المباشر والتصدير غير المتصل (`Render Studio`) بدون أي انحراف زمني.

---

## 5. كيف تتنقل المركبة عند التقاطعات بدون `findShortestPointPath` (تجوال حر)؟

إذا أردت مركبة تتجول عشوائياً أو وفق قراراتها عند كل تقاطع:
1. خذ `curPoint` و `prevPointId`.
2. اقرأ جيرانها من `curPoint.neighborIds` (باستثناء `prevPointId` حتى لا ترجع للخلف إلا في نهاية طريق مسدود).
3. إذا كانت `curPoint.isIntersection === true`، اختر أحد الفروع المتاحة (`nextCandidates`), أو اختر النقطة التالية على نفس الشارع (`roadId`) للاستمرار مباشرة!

```ts
import { RoadNetwork, RoadPoint } from '../../world/RoadNetwork';

function pickNextWaypoint(current: RoadPoint, fromId: string | null): RoadPoint | null {
  const candidates = current.neighborIds.filter((id) => id !== fromId);
  const pool = candidates.length > 0 ? candidates : current.neighborIds;
  if (pool.length === 0) return null;

  const sameRoadId = pool.find((id) => {
    const pt = RoadNetwork.getPointById(id);
    return pt?.roadIds.includes(current.roadId);
  });

  return RoadNetwork.getPointById(sameRoadId ?? pool[0]) ?? null;
}
```

---

## 6. قائمة التحقق السريعة عند بناء عنصر طريق/مركبة جديدة

- [ ] استدعِ `getNearestPoint` / `findShortestPointPath` / `getRoadPoints` من `src/world/RoadNetwork.ts`.
- [ ] لا تعدّل `RoadNetwork.ts` أو `Core` لتحريك مركبة محددة — منطق الحركة والسرعة واختيار الوجهات يبقى داخل ملف العنصر نفسه (`src/elements/...`).
- [ ] نفّذ كلاً من `update(delta, elapsed, env)` و `evaluateAt(timeSeconds, env)` حتى يعمل العنصر في العرض الحي وفي `Render Studio`.
- [ ] ضع محور ارتكاز إطارات المركبة عند `y = 0` في مجسمها حتى تلامس الإطارات سطح الإسفلت (`point.y`) تماماً بدون غوص أو طفو.
