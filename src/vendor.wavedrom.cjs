/**
 * The inlined WaveDrom build (MIT) plus its default skin module. The skin
 * module is itself the WaveSkin wrapper — `{ default: OnmlTree }` — exactly
 * the shape `renderAny` consumes.
 */
module.exports = {
  wavedrom: require('wavedrom'),
  skin: require('wavedrom/skins/default.js'),
}
