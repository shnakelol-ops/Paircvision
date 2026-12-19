/** DOM skeleton of the R4 editor (identical ids to the accepted benchmark). Crop, model and benchmark panels are intentionally absent in Phase 1. */
export const SKELETON = `<div id="stage"><canvas id="cv"></canvas>
<div id="strip"></div><div id="top"></div><nav id="rail" aria-label="Tools"></nav><div id="fly"></div><div id="pop"></div><div id="swrow"></div><div id="ctx"></div><div id="mk"></div><div id="act"></div><button id="unhide" aria-label="Show toolbars">⌄</button><div id="toast" role="status"></div>
<div id="modal"><div><img id="out" alt="Annotated frame"><div class="bar"><a class="tb p" id="dl" download="telestration.png">Save PNG</a><button class="tb" id="share" type="button">Share</button><button class="tb" id="mclose" type="button">Close</button></div></div></div>
</div>`;
