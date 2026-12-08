from datetime import date

import pandas as pd
import requests
import streamlit as st

API_URL = "http://127.0.0.1:8000"

st.set_page_config(page_title="ShelfSignal", page_icon="📦", layout="wide")

if "flash" in st.session_state:
    st.toast(st.session_state.pop("flash"))


def api_get(path):
    try:
        resp = requests.get(f"{API_URL}{path}", timeout=5)
        resp.raise_for_status()
        return resp.json()
    except requests.RequestException:
        st.error("Can't reach the ShelfSignal API. Start it with `fastapi dev app/main.py`, then refresh.")
        st.stop()


def friendly_errors(detail):
    if isinstance(detail, str):
        return [detail]
    return [f"{str(err['loc'][-1]).replace('_', ' ').capitalize()}: {err['msg']}" for err in detail]


def highlight(row):
    color = "background-color: #fde2e2" if row["Status"] != "OK" else ""
    return [color] * len(row)


# ---------- Sidebar: pick region -> market -> store, and a threshold ----------
locations = api_get("/locations")
if not locations:
    st.info("No stores yet. Run: python -m scripts.seed")
    st.stop()

with st.sidebar:
    st.header("📦 ShelfSignal")

    regions = sorted({loc["region"] for loc in locations})
    region = st.selectbox("Region", regions)

    markets = sorted({loc["market"] for loc in locations if loc["region"] == region})
    market = st.selectbox("Market", markets)

    market_stores = [loc for loc in locations if loc["market"] == market]
    picked = st.selectbox(
        "Store", market_stores,
        format_func=lambda loc: f"{loc['store']} · {loc['city']}",
    )
    store = {"id": picked["store_id"], "name": picked["store"], "city": picked["city"]}

    threshold = st.slider(
        "Flag shortages above (%)", min_value=0, max_value=25, value=5,
        help="Small differences are often counting noise. Only shortages bigger than this are flagged.",
    )

# ---------- Load and analyse this store's data ----------
events = api_get(f"/stores/{store['id']}/events")
deliveries = pd.DataFrame(events["deliveries"])
counts = pd.DataFrame(events["counts"])

dup_refs = set()
if not deliveries.empty:
    dup_refs = set(deliveries.loc[deliveries.duplicated("reference", keep=False), "reference"])
    deliveries["status"] = deliveries["reference"].map(lambda r: "⚠ Duplicate" if r in dup_refs else "OK")

flagged = pd.DataFrame()
if not counts.empty:
    counts["variance"] = counts["counted_qty"] - counts["expected_qty"]
    counts["variance_pct"] = (counts["variance"] / counts["expected_qty"].clip(lower=1) * 100).round(1)
    counts["status"] = counts["variance_pct"].map(lambda p: "⚠ Short" if p < -threshold else "OK")
    flagged = counts[counts["status"] != "OK"]

# ---------- Header and headline numbers ----------
st.title(f"{store['name']} · {store['city']}")
st.caption(f"Store #{store['id']} · shortages flagged above {threshold}%")

units_missing = int(-flagged["variance"].sum()) if not flagged.empty else 0
c1, c2, c3, c4 = st.columns(4)
c1.metric("Deliveries", len(deliveries), border=True)
c2.metric("Duplicate invoices", len(dup_refs), border=True)
c3.metric("Items short", len(flagged), border=True)
c4.metric("Units missing", units_missing, border=True)

alerts_tab, deliveries_tab, counts_tab, log_tab = st.tabs(
    ["🚨 Alerts", "🚚 Deliveries", "📋 Stock counts", "➕ Log a delivery"]
)

# ---------- Alerts in plain English ----------
with alerts_tab:
    if not dup_refs and flagged.empty:
        st.success("All clear. No duplicate deliveries or shortages above your threshold.")
    for ref in sorted(dup_refs):
        rows = deliveries[deliveries["reference"] == ref]
        first = rows.iloc[0]
        st.error(
            f"**Invoice {ref} was received {len(rows)} times**: {first['quantity']} × {first['item']} "
            f"from {first['vendor']} on {first['delivered_on']}. Check whether one is a double entry."
        )
    for _, row in flagged.iterrows():
        st.warning(
            f"**{row['item']} is short by {-row['variance']}** ({row['variance_pct']}%): "
            f"counted {row['counted_qty']}, expected {row['expected_qty']} on {row['counted_on']}."
        )

# ---------- Deliveries table ----------
with deliveries_tab:
    if deliveries.empty:
        st.info("No deliveries logged for this store yet.")
    else:
        columns = {"status": "Status", "delivered_on": "Date", "vendor": "Vendor",
                   "item": "Item", "quantity": "Qty", "reference": "Invoice"}
        table = deliveries[list(columns)].rename(columns=columns)
        st.dataframe(table.style.apply(highlight, axis=1), hide_index=True)

# ---------- Counts table ----------
with counts_tab:
    if counts.empty:
        st.info("No stock counts for this store yet.")
    else:
        columns = {"status": "Status", "counted_on": "Date", "item": "Item", "expected_qty": "Expected",
                   "counted_qty": "Counted", "variance": "Difference", "variance_pct": "Difference %"}
        table = counts[list(columns)].rename(columns=columns)
        st.dataframe(table.style.apply(highlight, axis=1), hide_index=True)

# ---------- Log a delivery ----------
with log_tab:
    st.caption("Fields marked * are required.")
    with st.form("new_delivery", clear_on_submit=True):
        left, right = st.columns(2)
        vendor = left.text_input("Vendor *", placeholder="e.g. Sysco")
        item = right.text_input("Item *", placeholder="e.g. Burger buns")
        quantity = left.number_input("Quantity *", min_value=1, step=1)
        delivered_on = right.date_input("Delivered on *", value=date.today(), max_value=date.today())
        reference = left.text_input("Invoice number *", placeholder="e.g. INV-1004")
        submitted = st.form_submit_button("Save delivery", type="primary")

    if submitted:
        missing = [name for name, value in
                   [("Vendor", vendor), ("Item", item), ("Invoice number", reference)] if not value.strip()]
        known_refs = set(deliveries["reference"]) if not deliveries.empty else set()
        if missing:
            st.warning("Please fill in: " + ", ".join(missing))
        elif reference.strip() in known_refs:
            st.error(f"Invoice {reference.strip()} was already received at this store. Not saved, to avoid double-counting.")
        else:
            payload = {
                "store_id": store["id"],
                "vendor": vendor.strip(),
                "item": item.strip(),
                "quantity": int(quantity),
                "delivered_on": delivered_on.isoformat(),
                "reference": reference.strip(),
            }
            resp = requests.post(f"{API_URL}/deliveries", json=payload, timeout=5)
            if resp.status_code == 201:
                st.session_state["flash"] = f"Saved delivery {payload['reference']}"
                st.rerun()
            else:
                for message in friendly_errors(resp.json()["detail"]):
                    st.error(message)