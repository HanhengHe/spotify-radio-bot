import datetime as dt
import json
import unittest
from radio import ROOT, select, validate

TODAY = dt.date(2026, 12, 11)
KEY = "test-only"
CONFIG = json.loads((ROOT / "config.json").read_text())
STATIONS = [{"id":g,"number":str(v["stations"][0])} for g,v in CONFIG["groups"].items()]

def rows_for(count=150):
    return [{"channelId":s["id"],"spotify":{"id":f"{i*1000+j:022d}"},"track":{"title":f"song {i} {j}","artists":[f"artist {i} {j}"]}} for i,s in enumerate(STATIONS) for j in range(count)]

class SelectionTests(unittest.TestCase):
    def test_weights(self):
        validate(CONFIG)
        tracks, history, genres = select(rows_for(),STATIONS,{},KEY,TODAY,CONFIG)
        self.assertEqual(len(tracks),100)
        self.assertEqual(genres,{g:v["weight"] for g,v in CONFIG["groups"].items()})
        self.assertEqual(len(set(tracks)),100)
    def test_redistribute(self):
        rows = [r for r in rows_for() if r["channelId"] != "Pop"]
        tracks, _, genres = select(rows,STATIONS,{},KEY,TODAY,CONFIG)
        self.assertEqual(len(tracks),100)
        self.assertNotIn("Pop",genres)
    def test_history(self):
        rows = rows_for()
        tracks, history, _ = select(rows,STATIONS,{},KEY,TODAY,CONFIG)
        next_tracks, _, _ = select(rows,STATIONS,history,KEY,TODAY+dt.timedelta(days=1),CONFIG)
        self.assertFalse(set(tracks)&set(next_tracks))
    def test_artist_limit(self):
        rows = rows_for(10)
        for r in rows:
            r["track"]["artists"] = ["one artist"]
        tracks, _, _ = select(rows,STATIONS,{},KEY,TODAY,CONFIG)
        self.assertEqual(len(tracks),2)
    def test_feed_deeplink(self):
        stations = [{"id": "194adbca-34d6-cb94-b153-3488ee563308",
                     "name": "SiriusXM Hits 1", "number": "2",
                     "deeplink": "siriusxmhits1", "genres": ["pop"]}]
        rows = [{"channelId": "siriusxmhits1",
                 "track": {"id": "XYZB-BGJT", "artists": ["Example Artist"], "title": "Example Song"},
                 "spotify": {"id": "37Vct7oArn3tHN3XXCJJ7p"}}]
        tracks, _, genres = select(rows, stations, {}, KEY, TODAY, CONFIG)
        self.assertEqual(tracks, ["spotify:track:37Vct7oArn3tHN3XXCJJ7p"])
        self.assertEqual(genres, {"Pop": 1})
    def test_unknown_station(self):
        self.assertEqual(select(rows_for(),[],{},KEY,TODAY,CONFIG)[0],[])
    def test_duplicate_tracks(self):
        rows = rows_for(1)
        tracks, _, _ = select(rows*10,STATIONS,{},KEY,TODAY,CONFIG)
        self.assertEqual(len(tracks),5)

if __name__ == "__main__":
    unittest.main()
