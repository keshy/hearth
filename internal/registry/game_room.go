package registry

import "slices"

const GameRoomApp = "games"

type GameTitle struct {
	ID    string
	Title string
	Path  string // Pages and assets for standalone games. Room games use the lobby.
}

var gameTitles = []GameTitle{
	{ID: "chess", Title: "Chess"},
	{ID: "codenames", Title: "Codenames"},
	{ID: "imposter", Title: "Imposter"},
	{ID: "battleship", Title: "Battleship"},
	{ID: "tictactoe", Title: "Tic-Tac-Toe"},
	{ID: "snakes", Title: "Snakes & Ladders"},
	{ID: "ludo", Title: "Ludo"},
	{ID: "cricket", Title: "Cricket", Path: "/cricket"},
	{ID: "hoops", Title: "Hardwood", Path: "/hoops"},
	{ID: "racing", Title: "Redline", Path: "/racing"},
	{ID: "strike", Title: "Strike Force", Path: "/strike"},
}

func GameTitles() []GameTitle { return slices.Clone(gameTitles) }

func GameTitleByID(id string) (GameTitle, bool) {
	for _, g := range gameTitles {
		if g.ID == id {
			return g, true
		}
	}
	return GameTitle{}, false
}
