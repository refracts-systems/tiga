import {
  Bone,
  BoxGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
} from "three"
import { expect, it, vi } from "vitest"
import { disposeLoaded } from "solid-tiga/resource"

it("frees what the objects of a loaded scene hold themselves, once each", () => {
  const geometry = new BoxGeometry()
  const material = new MeshBasicMaterial()
  const skeleton = new Skeleton([new Bone()])
  const light = new DirectionalLight()
  const many = new InstancedMesh(geometry, material, 2)
  // Two meshes on one skeleton, as in a character with separate clothes.
  const [body, coat] = [new SkinnedMesh(geometry, material), new SkinnedMesh(geometry, material)]
  body.skeleton = coat.skeleton = skeleton
  const freed = [geometry, material, skeleton, light, many].map((each) => vi.spyOn(each, "dispose"))
  disposeLoaded({ scene: new Group().add(body, coat, light, many) })
  expect(freed.map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1, 1, 1])
})
