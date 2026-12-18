class ChainGraph {

  constructor(width, height, junctions, chains, slots, strokeChains = null, analysis = null) {
      this.width = width | 0;
      this.height = height | 0;
      this.junctions = junctions || [];
      this.chains = chains || [];
      this.slots = slots || new Map();
      this.strokeChains = strokeChains || null;
      this.analysis = analysis || null;
    }
  getJunctionCount() {
    return this.junctions.length;
  }

  getChainCount() {
    return this.chains.length;
  }
}

globalThis.ChainGraph = ChainGraph;
if (typeof module !== 'undefined' && module.exports) module.exports = ChainGraph;