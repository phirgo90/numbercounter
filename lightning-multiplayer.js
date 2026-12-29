/* Blitzrunde Multiplayer: adjustable scoring, local game state, UI and CSV export. */
(function () {
    "use strict";
    const setupKey = "blitz_multiplayer_setup";
    const gameKey = "blitz_multiplayer_game_v1";
    // Clockwise order on a standard dartboard, starting at the top.
    const board = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
    const targets = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
    const validNumber = (n) => Number.isInteger(n) && (n === 0 || targets.includes(n));
    const label = (n) => n === 25 ? "Bullseye" : n === 0 ? "NULL" : String(n);
    const get = (id) => document.getElementById(id);
    const readStorage = (key) => {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    };
    const setup = readStorage(setupKey);
    if (!setup || !Array.isArray(setup.players) || setup.players.length < 1 ||
        setup.players.length > 4 || !setup.players.every((name) => typeof name === "string" && name.trim())) {
        get("missing").hidden = false;
        return;
    }
    const names = setup.players;
    const saved = readStorage(gameKey);
    const validPercent = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
    const legacy = saved?.signature === JSON.stringify(names) && saved?.history?.length;
    const hasWeights = validPercent(setup.near1) && validPercent(setup.near2);
    const near1 = hasWeights ? setup.near1 : legacy ? 0 : 50;
    const near2 = hasWeights ? setup.near2 : legacy ? 0 : 25;
    // Zero weights retain compatibility with existing exact-hit-only saves.
    const signature = near1 === 0 && near2 === 0 ? JSON.stringify(names)
        : JSON.stringify({ players: names, near1, near2 });
    let history = saved?.signature === signature && Array.isArray(saved.history) ? saved.history.slice() : [];

    // Score in integer hundredths to avoid floating-point tie/total errors.
    function scoreThrow(target, number) {
        if (target === number) return { points: 100, result: "hit" };
        const targetIndex = board.indexOf(target);
        const hitIndex = board.indexOf(number);
        if (targetIndex < 0 || hitIndex < 0) return { points: 0, result: "miss" };
        const difference = Math.abs(targetIndex - hitIndex);
        const distance = Math.min(difference, board.length - difference);
        if (distance === 1 && near1 > 0) return { points: near1, result: "near1" };
        if (distance === 2 && near2 > 0) return { points: near2, result: "near2" };
        return { points: 0, result: "miss" };
    }
    const formatPoints = (points) => String(points / 100).replace(".", ",");
    const resultLabel = { hit: "Treffer", near1: "Knapp (±1)", near2: "Knapp (±2)", miss: "Fehlwurf" };

    function initialState() {
        return {
            players: names.map(() => ({ index: 0, hits: 0, points: 0, throws: 0, numbers: [] })),
            active: 0, dartsInTurn: 0, finished: false, last: null, winner: null
        };
    }

    // One history entry is one physical dart; replay drives reload, CSV and undo.
    function applyThrow(state, number) {
        if (state.finished || !validNumber(number)) return false;
        const player = state.players[state.active];
        const target = targets[player.index];
        const hit = target === number;
        const { points, result } = scoreThrow(target, number);
        const index = state.active;
        player.throws++;
        player.numbers.push(number);
        if (hit) player.hits++;
        player.points += points;
        player.index++;
        state.last = { player: index, target, number, hit, points, result, playerThrow: player.throws };
        state.dartsInTurn++;
        if (state.players.every((p) => p.index === targets.length)) {
            state.finished = true;
        } else if (state.dartsInTurn === 3 || player.index === targets.length) {
            do {
                state.active = (state.active + 1) % state.players.length;
            } while (state.players[state.active].index === targets.length);
            state.dartsInTurn = 0;
        }
        return true;
    }

    let state;
    function replay() {
        state = initialState();
        let accepted = 0;
        for (const number of history) {
            if (!applyThrow(state, number)) break;
            accepted++;
        }
        if (accepted !== history.length) history = history.slice(0, accepted);
    }

    function save() {
        try {
            localStorage.setItem(gameKey, JSON.stringify({ signature, history }));
            get("storage-warning").hidden = true;
        } catch { get("storage-warning").hidden = false; }
    }

    function csvCell(value) {
        let text = String(value);
        if (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
        return '"' + text.replaceAll('"', '""') + '"';
    }

    function buildCSV() {
        const snapshot = initialState();
        const lines = ["Spieler;Wurf;Ziel;Treffer;Punkte;SpielerNr;WurfSpieler"];
        for (const [i, number] of history.entries()) {
            if (!applyThrow(snapshot, number)) break;
            const last = snapshot.last;
            lines.push([csvCell(names[last.player]), i + 1, last.target, last.number,
                formatPoints(last.points), last.player + 1, last.playerThrow].join(";"));
        }
        return "\uFEFF" + lines.join("\r\n") + "\r\n";
    }

    const grid = get("numberGrid");
    const dartButtons = [];
    function addButton(number, special = false) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "number" + (special ? " special" : "");
        button.textContent = label(number);
        let flashTimeout;
        button.addEventListener("click", () => {
            if (state.finished) return;
            const { result } = scoreThrow(targets[state.players[state.active].index], number);
            button.classList.remove("flash", "flashNear1", "flashNear2", "flashMiss");
            clearTimeout(flashTimeout);
            const flash = { hit: "flash", near1: "flashNear1", near2: "flashNear2", miss: "flashMiss" }[result];
            button.classList.add(flash);
            flashTimeout = setTimeout(() => button.classList.remove(flash), 100);
            if (!applyThrow(state, number)) return;
            history.push(number);
            save();
            render();
        });
        dartButtons.push(button);
        grid.append(button);
    }
    for (let n = 1; n <= 20; n++) addButton(n);
    addButton(25, true);
    grid.append(document.createElement("div"));
    addButton(0, true);

    function render() {
        const { finished, active, last } = state;
        get("target").textContent = finished ? "Finished" : label(targets[state.players[active].index]);
        get("lastNumber").textContent = last ? label(last.number) : "—";
        const lastResult = get("last-result");
        lastResult.textContent = last ? resultLabel[last.result] + " · +" + formatPoints(last.points) + " P." : "—";
        lastResult.dataset.result = last ? last.result : "";
        if (!finished) get("turn").textContent = names[active] + " · Wurf " + (state.dartsInTurn + 1) + " von 3";
        else {
            const best = Math.max(...state.players.map((p) => p.points));
            const leaders = names.filter((_, i) => state.players[i].points === best);
            get("turn").textContent = names.length === 1 ? formatPoints(best) + " von 21 Punkten"
                : (leaders.length === 1 ? leaders[0] + " gewinnt!" : "Gleichstand: " + leaders.join(", ")) + " · " + formatPoints(best) + " P.";
        }
        get("players").replaceChildren(...state.players.map((p, i) => {
            const row = document.createElement("li");
            if (!finished && i === active) row.setAttribute("aria-current", "true");
            const name = document.createElement("span");
            name.textContent = names[i];
            const stat = document.createElement("strong");
            stat.textContent = formatPoints(p.points) + " P. · " + p.hits + " Treffer · " + p.throws + "/21";
            row.append(name, stat);
            return row;
        }));
        dartButtons.forEach((button) => { button.disabled = finished; });
        ["undo", "clear", "export"].forEach((id) => { get(id).disabled = history.length === 0; });

        const historyBox = get("history");
        if (historyBox) {
            historyBox.replaceChildren(...state.players.map((p, i) => {
                const row = document.createElement("p");
                const name = document.createElement("strong");
                name.textContent = names[i] + ": ";
                row.append(name, document.createTextNode(p.numbers.length ? p.numbers.map(label).join("  ") : "—"));
                return row;
            }));
        }
    }

    get("undo").addEventListener("click", () => {
        if (!history.length) return;
        history.pop();
        replay();
        save();
        render();
    });
    get("clear").addEventListener("click", () => {
        if (!history.length || !window.confirm("Neues Spiel starten? Der aktuelle Spielstand wird verworfen.")) return;
        history = [];
        replay();
        save();
        render();
    });
    get("export").addEventListener("click", () => {
        if (!history.length) return;
        const url = URL.createObjectURL(new Blob([buildCSV()], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "blitzrunde_multiplayer_" +
            new Date().toISOString().replace(/[:.]/g, "-") + ".csv";
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    replay();
    render();
    get("game").hidden = false;
})();
