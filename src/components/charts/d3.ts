/**
 * The parts of d3 the charts use. Importing the "d3" bundle also pulls in d3-transition (and the timer and
 * easing code behind it), which patches selections even though no chart animates: about 15 KB of the first
 * download for nothing. Add a module here when a chart needs more.
 */
export { select, type Selection } from "d3-selection";
export { scaleBand, scaleLinear } from "d3-scale";
export { line, curveMonotoneX } from "d3-shape";
export { axisBottom, axisLeft } from "d3-axis";
export { extent } from "d3-array";
