# OFEED namespaces for IOF XML start settings

Tracking: [#582](https://github.com/orienteerfeed/ofeed/issues/582).

## Goal

Use `https://ofeed.live/xml/extensions/1` for start settings inside IOF
v3 `Class/Extensions` on StartList and ResultList uploads. Accept namespace
aliases and inline default namespace declarations.

## Compatibility and rollout

New exporters should use the canonical `https://ofeed.live/xml/extensions/1`
namespace. Readers continue to accept the previously announced
`https://orienteerfeed.com/xml/extensions/1` URI during the transition.

When the same field appears in multiple namespaces, the priority is canonical
OFEED, previous OFEED, QuickEvent, then unqualified. QuickEvent includes
`http://quickevent.cz/datastandard/extensions` and the legacy `qe:` prefix.
A higher-priority StartWindow replaces the whole lower-priority
window, so two different windows are never accidentally combined. Missing
fields preserve already saved settings. Ignore unrelated namespaces even
when they use matching local names.

Deploy the OFEED reader first. Then update and roll out the QuickEvent and
other exporters. Remove QuickEvent namespace and legacy prefix support only
after the affected clients have upgraded (see TODO in the resolver). This
change does not modify any other repositories, the database, or the upload
protocol.

```xml
<Extensions xmlns:ofeed="https://ofeed.live/xml/extensions/1">
  <ofeed:StartMode>WaveStart</ofeed:StartMode>
  <ofeed:StartWindow>
    <ofeed:StartTime>2026-05-01T10:00:00+02:00</ofeed:StartTime>
    <ofeed:EndTime>2026-05-01T11:30:00+02:00</ofeed:EndTime>
  </ofeed:StartWindow>
</Extensions>
```

## OFeed export elements

OFeed's own IOF XML 3.0 export ([spec](iof-xml-export.md), ADR 0023) writes
`ofeed:StartMode` and `ofeed:StartWindow` as above, so its files round-trip
through the upload. Other OFeed values are attributes of OFeed elements in the
`Extensions` of the matching IOF element: `ofeed:Event`, `ofeed:Class`,
`ofeed:Competitor`, `ofeed:Team`, `ofeed:Organisation`, `ofeed:Control`,
`ofeed:Course` and `ofeed:Map`. IOF.xsd allows no foreign attributes on IOF
elements, so these values never appear as attributes of `Class` or other IOF
elements. The upload ignores them.

## Acceptance and tests

Test raw StartList and ResultList inputs through the same parser and class
persistence path as uploads. Cover the current and previous OFEED URIs, alternate prefixes, inline
default namespace, inherited and shadowed declarations, old QuickEvent and
unqualified files, priority in mixed files, partial windows, and unrelated
local-name collisions. Verify unchanged upload and schema validation behavior.
