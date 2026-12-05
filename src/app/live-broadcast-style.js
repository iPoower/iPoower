// Habillage « retransmission de course » de l'onglet Live (04/12/2026) : palette carbone confinée à .bx, sans logo ni police
// officielle de la F1. Mise en page par conteneur : une colonne (téléphone), deux colonnes dès 720 px, trois dès 1100 px.
const LIVE_BC_STYLE = `<style>
#secLive .bx{container-type:inline-size;color-scheme:dark;--bx-bg:#09090c;--bx-pn:#14151a;--bx-pn2:#1c1e25;--bx-deep:#0d0e12;--bx-ln:#272a33;--bx-ln2:#3a3d48;--bx-fg:#f3f4f6;--bx-fg2:#a9afba;
--bx-red:#f0162e;--bx-purple:#b45cff;--bx-g0:#2fcf7a;--bx-g1:#f2c230;--bx-g2:#ff8c2b;--bx-g3:#ff4a4a;--bx-ice:#62c7f0;--bx-rain:#5b86ff;
margin:0 -14px -14px;padding:0 0 14px;background:var(--bx-bg);color:var(--bx-fg);font:14px/1.45 var(--f-body);border-radius:0 0 6px 6px;overflow:hidden}
@media (max-width:760px){#secLive .bx{margin:0 -12px -12px}}
#secLive .bx *{box-sizing:border-box;min-width:0}
#secLive .bx h3,#secLive .bx p{margin:0}
#secLive .bx :where(button){font:inherit;color:inherit;cursor:pointer;touch-action:manipulation}
#secLive .bx :focus-visible{outline:2px solid #fff;outline-offset:2px}
#secLive .bx .l0{--lv:var(--bx-g0);--on:#04210f}#secLive .bx .l1{--lv:var(--bx-g1);--on:#2a2000}#secLive .bx .l2{--lv:var(--bx-g2);--on:#2b1300}#secLive .bx .l3{--lv:var(--bx-g3);--on:#2a0505}#secLive .bx .lx{--lv:#3a3d48;--on:#f3f4f6}
#secLive .bx-hdr{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;padding:10px 12px;border-top:4px solid var(--bx-red);border-bottom:1px solid var(--bx-ln);background:repeating-linear-gradient(135deg,#111217 0 6px,#0c0d11 6px 12px)}
#secLive .bx-brand{font:italic 800 22px/1 var(--f-disp);letter-spacing:.05em;display:flex;align-items:center;gap:9px;text-transform:uppercase}
#secLive .bx-brand i{width:22px;height:14px;background:var(--bx-red);transform:skewX(-20deg);display:inline-block}
#secLive .bx-live{display:inline-flex;align-items:center;gap:6px;font:600 12px var(--f-mono);padding:3px 8px;border:1px solid var(--bx-red);background:rgba(240,22,46,.18);border-radius:2px}
#secLive .bx-live b{width:7px;height:7px;border-radius:50%;background:var(--bx-red);animation:bxBlink 1.2s infinite}
@keyframes bxBlink{50%{opacity:.2}}
#secLive .bx-trk{display:inline-flex;align-items:center;gap:8px;padding:4px 10px;background:var(--lv);color:var(--on);font:italic 800 16px var(--f-disp);letter-spacing:.05em;border-radius:2px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
#secLive .bx-sp{flex:1}
#secLive .bx-sim{font:600 11px var(--f-mono);border:1px solid var(--bx-ln2);color:var(--bx-fg2);padding:3px 7px;border-radius:2px}
#secLive .bx-clk{font:600 16px var(--f-mono);font-variant-numeric:tabular-nums}
#secLive .bx-fl{display:inline-flex;gap:2px;flex:none}
#secLive .bx-fl i{width:11px;height:11px;display:block;background:var(--c);box-shadow:0 0 0 1px rgba(0,0,0,.35)}
#secLive .bx-route{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;padding:8px 12px 0;font:600 12px var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-route b{color:var(--bx-fg);font:italic 800 17px var(--f-disp);letter-spacing:.04em;text-transform:uppercase;overflow-wrap:anywhere}
#secLive .bx-grid{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"main" "tower" "side";gap:12px;padding:12px 12px 0;align-items:start}
@container (min-width:720px){#secLive .bx-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:"main main" "tower side"}}
@container (min-width:1100px){#secLive .bx-grid{grid-template-columns:250px minmax(0,1fr) 300px;grid-template-areas:"tower main side"}}
#secLive .bx-tower{grid-area:tower}#secLive .bx-main{grid-area:main;display:flex;flex-direction:column;gap:12px}#secLive .bx-side{grid-area:side;display:flex;flex-direction:column;gap:12px}
#secLive .bx-pan{background:var(--bx-pn);border:1px solid var(--bx-ln);border-radius:4px;overflow:hidden}
#secLive .bx-ph{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 8px;padding:8px 10px;background:var(--bx-deep);border-bottom:2px solid var(--bx-red)}
#secLive .bx-ph h3{font:italic 800 17px/1 var(--f-disp);letter-spacing:.07em;text-transform:uppercase}
#secLive .bx-ph small{font:11px var(--f-mono);color:var(--bx-fg2);text-align:right}
#secLive .bx-thead{display:grid;grid-template-columns:24px 4px 50px minmax(0,1fr) auto;gap:7px;padding:6px 12px 4px;font:600 11px var(--f-mono);color:var(--bx-fg2);letter-spacing:.05em}
#secLive .bx-list{display:flex;flex-direction:column;padding:0 4px 6px}
#secLive .bx-row{display:grid;grid-template-columns:24px 4px 50px minmax(0,1fr) auto;align-items:center;gap:7px;min-height:44px;padding:0 8px;border:0;background:transparent;text-align:left;border-radius:2px;font-size:13px;width:100%}
#secLive .bx-row:nth-child(odd){background:rgba(255,255,255,.03)}
#secLive .bx-row:hover{background:rgba(255,255,255,.08)}
#secLive .bx-row[aria-pressed=true]{background:#f3f4f6;color:#0b0b0e}
#secLive .bx-row .xpos{font:italic 800 17px var(--f-disp);text-align:right}
#secLive .bx-row .xbar{width:4px;height:18px;background:var(--lv)}
#secLive .bx-row .xtm{font:500 14px var(--f-mono)}
#secLive .bx-row .xtag{font:700 11px var(--f-mono);letter-spacing:.05em;color:var(--bx-red);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#secLive .bx-row .xgap{font:500 12px var(--f-mono);color:var(--bx-fg2);text-align:right}
#secLive .bx-row[aria-pressed=true] .xgap{color:#3a3d48}
#secLive .bx-row .xgap.xpole{color:var(--bx-purple);font-weight:600}
#secLive .bx-empty{padding:12px;font:12px/1.5 var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-vsw{display:inline-flex;gap:2px;padding:2px;background:#050507;border:1px solid var(--bx-ln2);border-radius:3px}
#secLive .bx-vsw button{border:0;background:transparent;color:var(--bx-fg2);font:600 11.5px var(--f-mono);padding:5px 12px;min-height:44px;min-width:48px;border-radius:2px}
#secLive .bx-vsw button[aria-pressed=true]{background:#f3f4f6;color:#0b0b0e}
#secLive .bx-track{position:relative;height:470px;background:var(--bx-deep);background-image:linear-gradient(rgba(255,255,255,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.025) 1px,transparent 1px);background-size:28px 28px}
@container (min-width:720px){#secLive .bx-track{height:clamp(380px,52cqw,540px)}}
#secLive .bx-track svg,#secLive .bx-fig svg{position:absolute;inset:0;width:100%;height:100%}
#secLive .bx .tk-edge{fill:none;stroke:#3c3f4a;stroke-width:9;stroke-linecap:round;stroke-linejoin:round}
#secLive .bx .tk-base{fill:none;stroke:#23252d;stroke-width:6;stroke-linecap:round;stroke-linejoin:round}
#secLive .bx .tk-sec{fill:none;stroke-width:3.4;stroke-linecap:round;stroke-linejoin:round}
#secLive .bx .tk-prog{fill:none;stroke:#fff;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round;opacity:.85}
#secLive .bx-track text{font:600 11.5px var(--f-body);fill:var(--bx-fg2);paint-order:stroke;stroke:var(--bx-deep);stroke-width:4px;stroke-linejoin:round}
#secLive .bx-track text.xsl{font:italic 800 15px var(--f-disp);fill:#fff}
#secLive .bx-track text.xcar{font:700 11px var(--f-mono);fill:#fff}
#secLive .bx-track text.xkm{font:500 11px var(--f-mono);fill:var(--bx-fg2)}
#secLive .bx-track text.xnn{font:700 11px var(--f-mono);fill:#fff}
#secLive .bx-lights{position:absolute;left:8px;top:8px;z-index:2;display:flex;gap:3px;padding:5px;background:#050507;border:1px solid #2a2c34;border-radius:4px}
#secLive .bx-lamp{display:flex;flex-direction:column;gap:4px;padding:3px;background:#121318;border-radius:3px}
#secLive .bx-lamp i{width:11px;height:11px;border-radius:50%;background:#2b0b0f}
#secLive .bx-lamp.xon i{background:#ff1f2f;box-shadow:0 0 12px #ff1f2f}
#secLive .bx-lstate{position:absolute;right:8px;top:8px;z-index:2;font:italic 800 17px/1 var(--f-disp);letter-spacing:.05em;padding:6px 10px;background:#050507;border:1px solid #2a2c34;border-radius:3px;color:var(--st,#fff)}
#secLive .bx-spd{position:absolute;right:8px;top:46px;z-index:2;display:flex;align-items:center;gap:7px;padding:4px 8px;background:rgba(5,5,7,.84);border:1px solid #2a2c34;border-right:4px solid var(--bx-red);border-radius:3px;pointer-events:none}
#secLive .bx-spd .xv{display:grid;justify-items:end;gap:1px}
#secLive .bx-spd b{font:600 22px/1 var(--f-mono);font-variant-numeric:tabular-nums}
#secLive .bx-spd span{font:500 11px var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-spd small{font:600 11px var(--f-mono);color:#fff;font-variant-numeric:tabular-nums}
#secLive .bx-lim{display:grid;justify-items:center;gap:3px}
#secLive .bx-lim i{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:#2a2c34;border:4px solid #5a5e69;color:#a9afba;font:700 14px/1 "Arial Narrow",Arial,sans-serif;font-style:normal}
#secLive .bx-lim em{font:600 11px/1.1 var(--f-mono);color:var(--bx-fg2);font-style:normal;text-transform:uppercase;text-align:center;max-width:76px;overflow-wrap:anywhere}
#secLive .bx-hud{position:absolute;left:8px;bottom:8px;z-index:2;display:grid;gap:1px;padding:6px 9px;background:rgba(5,5,7,.84);border:1px solid #2a2c34;border-left:4px solid var(--bx-red);border-radius:3px;max-width:calc(100% - 16px);pointer-events:none}
#secLive .bx-hud b{font:600 22px/1.05 var(--f-mono);font-variant-numeric:tabular-nums;color:var(--hc,#fff)}
#secLive .bx-hud span{font:500 11px var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-hud small{font:600 11px var(--f-mono);letter-spacing:.04em;color:var(--bx-g1)}
@container (min-width:720px){#secLive .bx-lights{left:12px;top:12px;padding:7px;gap:5px}#secLive .bx-lamp i{width:15px;height:15px}#secLive .bx-lstate{right:12px;top:12px;font-size:22px}
#secLive .bx-spd{right:12px;top:54px;padding:6px 10px;gap:10px}#secLive .bx-spd b{font-size:30px}#secLive .bx-spd span{font-size:11px}#secLive .bx-lim i{width:46px;height:46px;border-width:5px;font-size:18px}
#secLive .bx-hud{left:12px;bottom:12px;padding:8px 12px}#secLive .bx-hud b{font-size:30px}#secLive .bx-hud span{font-size:12px}#secLive .bx-hud small{font-size:11px}}
#secLive .bx-carte{padding:10px;color-scheme:normal;color:var(--fg);background:var(--bg)}
#secLive .bx[data-view=plan] .bx-carte,#secLive .bx[data-view=carte] .bx-track,#secLive .bx:is([data-view=emb],[data-view=heli],[data-view=ens]) .bx-carte{display:none}
#secLive .bx:is([data-view=emb],[data-view=heli],[data-view=ens]) .bx-track>svg{visibility:hidden}
#secLive .bx-3d{position:absolute;inset:0;display:none;overflow:hidden;background:linear-gradient(#1d2a3c,#0d0e12)}
#secLive .bx-3d.xon{display:block}
#secLive .bx-3d canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab}
#secLive .bx-3dl{position:absolute;inset:0;pointer-events:none}
#secLive .bx-3dl span{position:absolute;left:0;top:0;height:22px;padding:0 7px;display:flex;align-items:center;white-space:nowrap;font:600 11.5px var(--f-body);color:#fff;background:rgba(5,5,7,.78);border:1px solid var(--bx-ln2);border-radius:2px}
#secLive .bx-3dl span.xsec{font:italic 800 13px var(--f-disp);border-color:var(--lv)}
#secLive .bx-3dl span.xme{font:700 11px var(--f-mono);border-color:var(--bx-red)}
#secLive .bx-3dm{position:absolute;inset:auto 12px 50%;text-align:center;color:var(--bx-fg2);font-size:13px}
#secLive .bx-3dnote{margin:0;padding:6px 10px;font:11px var(--f-mono);color:var(--bx-fg2);border-top:1px solid var(--bx-ln)}
#secLive .bx-3dnote.xfail{color:var(--bx-g1)}
#secLive .bx-vsw button:disabled{opacity:.45;cursor:not-allowed}
@container (max-width:559px){#secLive .bx-vsw{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));width:100%}#secLive .bx-vsw button{grid-column:span 2;padding:5px 4px;min-width:0}#secLive .bx-vsw button:is([data-bx-view=plan],[data-bx-view=carte]){grid-column:span 3}}
#secLive .bx-ctrl{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center}
#secLive .bx-go{background:var(--bx-red);color:#fff;border:0;min-height:50px;padding:8px 22px;font:italic 800 19px var(--f-disp);letter-spacing:.06em;clip-path:polygon(10px 0,100% 0,calc(100% - 10px) 100%,0 100%);text-transform:uppercase}
#secLive .bx-go:disabled{opacity:.45;cursor:default}
#secLive .bx-dep{display:flex;flex-direction:column;line-height:1.2}
#secLive .bx-dep b{font:600 22px var(--f-mono)}
#secLive .bx-dep span{font-size:12px;color:var(--bx-fg2)}
#secLive .bx-reset{border:1px solid var(--bx-ln2);background:var(--bx-pn2);border-radius:3px;padding:6px 12px;min-height:44px;font-size:12.5px;font-weight:600}
#secLive .bx-mount{display:flex;align-items:center;gap:10px;width:100%;padding:6px 14px 6px 8px;border:1px solid var(--bx-ln2);background:var(--bx-pn2);border-radius:8px;min-height:52px}
@container (min-width:720px){#secLive .bx-mount{width:auto;margin-left:auto;border-radius:28px}}
#secLive .bx-mount b{display:block;font:italic 800 16px/1.1 var(--f-disp);letter-spacing:.04em;text-transform:uppercase}
#secLive .bx-mount span{display:block;font-size:12px;color:var(--bx-fg2)}
#secLive .bx-mount small{display:block;font:500 11px var(--f-mono);color:var(--bx-fg2);letter-spacing:.03em}
#secLive .bx-mount.xdue{border-color:var(--bx-g2)}
#secLive .bx-mount em{font-style:normal;color:var(--bx-g2);font-weight:600}
#secLive .bx-cmp{width:30px;height:30px;border-radius:50%;border:5px solid var(--c);display:grid;place-items:center;font:700 11px var(--f-mono);background:#0b0b0e;color:#fff;flex:none;font-style:normal}
#secLive .bx-secs{display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
@container (min-width:720px){#secLive .bx-secs{grid-template-columns:repeat(3,minmax(0,1fr))}}
#secLive .bx-sb{background:var(--bx-pn);border:1px solid var(--bx-ln);border-left:5px solid var(--lv);border-radius:3px;padding:8px 10px;display:grid;grid-template-columns:54px auto minmax(0,1fr);grid-template-areas:"xsh xst xdl" "xsh xst xsw";column-gap:12px;align-items:center}
@container (min-width:720px){#secLive .bx-sb{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"xsh" "xst" "xdl" "xsw";border-left-width:1px;border-top:5px solid var(--lv)}}
#secLive .bx-sb.xpred{opacity:.72}
#secLive .bx-sb.xcur{background:#1d2029;box-shadow:inset 0 0 0 1px var(--lv);opacity:1}
#secLive .bx-sb .xsh{grid-area:xsh;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
@container (min-width:720px){#secLive .bx-sb .xsh{flex-direction:row;justify-content:space-between;align-items:center}}
#secLive .bx-sb .xsh b{font:italic 800 20px/1 var(--f-disp)}
#secLive .bx-sb .xst{grid-area:xst;font:600 18px var(--f-mono);line-height:1.15}
@container (min-width:720px){#secLive .bx-sb .xst{font-size:24px}}
#secLive .bx-sb .xdl{grid-area:xdl;font:600 12px var(--f-mono)}
#secLive .bx-sb .xtg{font:600 11px var(--f-mono);letter-spacing:.05em;color:var(--bx-fg2)}
#secLive .bx-sb.xcur .xtg{color:var(--bx-g0)}
#secLive .bx-sb .xsw{grid-area:xsw;font-size:12px;color:var(--bx-fg2);overflow-wrap:anywhere}
#secLive .bx-fig{position:relative;height:210px}
#secLive .bx-fig text{font:500 11px var(--f-mono);fill:var(--bx-fg2);paint-order:stroke;stroke:var(--bx-pn);stroke-width:4px}
#secLive .bx-lg{display:flex;flex-wrap:wrap;gap:4px 16px;padding:8px 10px 0;font:600 12px var(--f-mono)}
#secLive .bx-lg span{display:inline-flex;align-items:center;gap:6px}
#secLive .bx-lg i{width:18px;height:3px;background:var(--c)}
#secLive .bx-hyp{margin:4px 10px 10px!important;font:500 11px/1.45 var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-hyp b{color:#fff;font-weight:600}
#secLive .bx-iv{padding:12px;display:grid;gap:8px}
#secLive .bx-iv>b{font:600 34px/1 var(--f-mono)}
#secLive .bx-iv p{font-size:13px;color:var(--bx-fg2)}
#secLive .bx-tl{position:relative;height:26px;background:var(--bx-deep);border:1px solid var(--bx-ln);border-radius:2px;overflow:hidden}
#secLive .bx-tl .xrain{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,rgba(91,134,255,.55) 0 4px,rgba(91,134,255,.15) 4px 8px)}
#secLive .bx-tl .xtrip{position:absolute;top:5px;bottom:5px;background:#fff;border-radius:2px;min-width:3px}
#secLive .bx-tl .xtrip.xwet{background:var(--bx-g3)}
#secLive .bx-tla{display:flex;justify-content:space-between;font:11px var(--f-mono);color:var(--bx-fg2)}
#secLive .bx-radio{padding:12px;display:grid;gap:10px;background:linear-gradient(90deg,rgba(240,22,46,.12),transparent 60%)}
#secLive .bx-rname{display:flex;align-items:center;gap:8px;font:italic 800 15px var(--f-disp);letter-spacing:.06em}
#secLive .bx-rname i{width:4px;height:18px;background:var(--bx-red)}
#secLive .bx-wave{display:flex;gap:3px;align-items:center;height:30px}
#secLive .bx-wave i{width:4px;height:26px;background:var(--bx-fg2);border-radius:2px;transform:scaleY(.18)}
#secLive .bx-wave.xon i{background:var(--bx-red);animation:bxWave .8s ease-in-out infinite alternate;animation-delay:calc(var(--d) * -.11s)}
@keyframes bxWave{0%{transform:scaleY(.15)}100%{transform:scaleY(1)}}
#secLive .bx-radio p{font-size:15px;line-height:1.5}
#secLive .bx-btn{border:1px solid var(--bx-ln2);background:var(--bx-pn2);border-radius:3px;padding:6px 14px;min-height:44px;font-size:13px;font-weight:600;justify-self:start}
#secLive .bx-btn:hover{border-color:#fff}
#secLive .bx-btn:disabled{opacity:.45;cursor:default}
#secLive .bx-rc{list-style:none;margin:0;padding:6px;display:flex;flex-direction:column;gap:4px;max-height:330px;overflow:hidden}
#secLive .bx-rc li{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:8px;align-items:start;padding:7px 8px;background:var(--bx-deep);border:1px solid var(--bx-ln);font:500 12px/1.4 var(--f-mono);text-transform:uppercase;animation:bxIn .45s ease-out;overflow-wrap:anywhere}
#secLive .bx-rc li .xt{color:var(--bx-fg2)}
@keyframes bxIn{from{opacity:0;transform:translateY(-8px)}}
#secLive .bx-how{margin:12px 12px 0;padding:10px 12px;border:1px dashed var(--bx-ln2);border-radius:4px;font-size:12.5px;color:var(--bx-fg2)}
#secLive .bx-how summary{cursor:pointer;font:600 12px var(--f-mono);color:var(--bx-fg);min-height:44px;display:flex;align-items:center}
#secLive .bx-how p{margin-top:6px}
@media (prefers-reduced-motion:reduce){#secLive .bx-live b,#secLive .bx-wave.xon i,#secLive .bx-rc li{animation:none}}
</style>`;
