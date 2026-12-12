# Web Console 1.6.252

Service and host container charts now draw only received samples. A single
sample appears as a point. An idle series lies on the baseline. RMS values
and sort order still use the same rolling window.

The default metric columns fit the width of the panel. Narrow panels use
labeled rows. Wide optional columns and manual resizing remain available.

For QA, expand an active load balancer in Stacks, check its upgrade target,
then open Containers. Check the first and subsequent samples, idle values,
IP, host and action menu. Change the panel width and the visible columns.
The release workflow includes a focused `container-stats` test suite.
