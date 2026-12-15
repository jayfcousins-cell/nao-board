/* Where this board keeps its tasks, and where its worker runs. Everything is on GitHub.
 *
 * data:    the private repo with board.json (what people changed on the board) and repo.json
 *          (tasks, transcripts and notes, written by the worker). Who can see and edit the board
 *          = who has access to this repo.
 * code:    this repo. Its worker (.github/workflows/worker.yml) runs every half hour and reads the
 *          team's repo, the calls and the recorders, with the keys kept in this repo's locked settings.
 * lockKey: the worker's public key. A recorder key pasted on the board is locked with it in the
 *          browser, so only the worker can open it. Starting your own? See README, "Start your own".
 */
window.NAO_CONFIG = {
  mode: 'repo',
  data: 'jayfcousins-cell/nao-board-data',
  file: 'board.json',
  code: 'jayfcousins-cell/nao-board',
  worker: 'worker.yml',
  lockKey: 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAnvdNlCqopZKtiOTcO5Kd5ToGYMs+mqnIXIqisuzpTN5BK7wCJIazuklN5+IYndIgPxmphPsJT0egOi/XUFKscxc89UH+SxKbZ2SwBWt1f8j/jBBO4Iwj5nOiHDdW0wLEyLbOxGnYauw9Vt9Udo2cuz/6WiIZTRIMgR4mS7sUdV4Fq63QSCzQN2pXvEGOgkwwugcU3DgW2vsu9untnKw3VkDF/4Kyh8w+c8E70hnNpAXNdAc2mWtiODNe3PRGX1COCO4pyePCUkXSOjmq43NYKI0fUxd6CYGhO41Bg9GEmQ5BRLBVXo8m7ruZ95sGFWky+I9+eHHgDTobi5YBA0fM4QwOTiV1rvngFFrScmyxW6fnmMxvPGxbuwrWgv2fOcAom2DhZ91m/BfKxP6wLIU0pbE1yvVKxIMgGgbmjapWzJdsHu699UtQ2Sp2pwFNtzVYVaN9YCZtoshwHKBxAZKQcAKhWJ4SokTaF2IWCXBH2gSuEF3tTzzWzYwuHK+k8IIdAgMBAAE=',
  // GitHub names to the names shown on the board. Anyone else shows by their GitHub name.
  people: { 'jayfcousins-cell': 'Jay', 'QBFrank': 'Simon' },
};
