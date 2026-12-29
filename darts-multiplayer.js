/* Shared rules and UI for the two local, pass-and-play games. */
(function () {
    "use strict";
    const mode = document.body.dataset.mode;
    const clock = mode === "clock";
    const setupKey = mode + "_multiplayer_setup";
    const gameKey = mode + "_multiplayer_game_v1";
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
    const signature = JSON.stringify(names);
    const saved = readStorage(gameKey);
    let history = saved?.signature === signature && Array.isArray(saved.history) ? saved.history.slice() : [];

    function initialState() {
        return {
            players: names.map(() => ({ index: 0, hits: 0, throws: 0, numbers: [] })),
            active: 0, dartsInTurn: 0, finished: false, last: null, winner: null
        };
    }

    // One history entry is one physical dart; replay drives reload, CSV and undo.
    function applyThrow(state, number) {
        if (state.finished || !validNumber(number)) return false;
        const player = state.players[state.active];
        const target = targets[player.index];
        const hit = target === number;
        const index = state.active;
        player.throws++;
        player.numbers.push(number);
        if (hit) player.hits++;
        if (hit || !clock) player.index++;
        state.last = { player: index, target, number, hit, playerThrow: player.throws };
        state.dartsInTurn++;
        if (clock && player.index === targets.length) {
            state.winner = index;
            state.finished = true;
        } else if (!clock && state.players.every((p) => p.index === targets.length)) {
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
                Number(last.hit), last.player + 1, last.playerThrow].join(";"));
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
            const hit = number === targets[state.players[state.active].index];
            button.classList.remove("flash", "flashMiss");
            clearTimeout(flashTimeout);
            const flash = hit ? "flash" : "flashMiss";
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
        if (!finished) get("turn").textContent = names[active] + " · Wurf " + (state.dartsInTurn + 1) + " von 3";
        else if (clock) {
            const winner = state.players[state.winner];
            get("turn").textContent = names[state.winner] + (names.length === 1 ? " fertig" : " gewinnt!") + " · " + winner.throws + " Würfe";
        } else {
            const best = Math.max(...state.players.map((p) => p.hits));
            const leaders = names.filter((_, i) => state.players[i].hits === best);
            get("turn").textContent = names.length === 1 ? best + " von 21 Treffern"
                : (leaders.length === 1 ? leaders[0] + " gewinnt!" : "Gleichstand: " + leaders.join(", ")) + " · " + best + " Treffer";
        }
        get("players").replaceChildren(...state.players.map((p, i) => {
            const row = document.createElement("li");
            if (!finished && i === active) row.setAttribute("aria-current", "true");
            const name = document.createElement("span");
            name.textContent = names[i];
            const stat = document.createElement("strong");
            stat.textContent = clock
                ? p.hits + "/21 · " + p.throws + " Würfe"
                : p.hits + " Treffer · " + p.throws + "/21";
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
        link.download = (clock ? "around_the_clock" : "blitzrunde") + "_multiplayer_" +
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
