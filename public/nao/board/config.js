/* Where this board keeps its tasks. Fork this repo, make your own private data repo with a
 * board.json in it (copy board.example.json), and change `data` to point at it.
 *
 * mode 'repo':   no server. Each person signs in with their own GitHub token, and the board reads
 *                and saves board.json in the data repo. Who can see and edit = who has access there.
 * mode 'server': the original set-up, talking to a server at /api/nao-board. Only if you run one.
 *                Add your own `firebase: { apiKey, authDomain, projectId }` here for Google sign-in.
 */
window.NAO_CONFIG = {
  mode: 'repo',
  data: 'jayfcousins-cell/nao-board-data',
  file: 'board.json',
  // GitHub names to the names shown on the board. Anyone else shows by their GitHub name.
  people: { 'jayfcousins-cell': 'Jay', 'QBFrank': 'Simon' },
};
