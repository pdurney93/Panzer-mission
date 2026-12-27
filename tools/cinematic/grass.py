"""Seeded bent meadow clumps in world metres along the planned camera paths."""
import numpy as np


def meadow(pkg, grid, cine, count=42000):
    rng = np.random.default_rng(773311)
    # Sample only the visible side of each camera and distribute around the
    # subject and the foreground. Positions stay fixed through the entire film.
    shots = pkg.tracks["shot_index"]
    index = rng.integers(0, len(shots), count)
    eye = cine["eye"][index].astype(float)
    w, x, y, z = cine["quat"][index].T
    forward = -np.stack((2*(x*z+y*w), 2*(y*z-x*w)), axis=1)
    forward /= np.maximum(1e-8, np.linalg.norm(forward,axis=1)[:,None])
    r = rng.uniform(.12, 1.3, count) * np.minimum(52, cine["focus"][index])
    across = rng.uniform(-1,1,count)*(r*20/cine["lens"][index]+1.7)
    xy = eye[:,:2] + r[:,None]*forward + across[:,None]*np.stack((-forward[:,1], forward[:,0]),axis=1)
    u,v = grid._scene_frac(xy[:,0],xy[:,1])
    u,v = np.clip([u,v],0,grid.n-1.001)
    i,j = u.astype(int),v.astype(int)
    def interp(a):
        return (a[j,i]*(1-(u-i))+a[j,i+1]*(u-i))*(1-(v-j)) + (a[j+1,i]*(1-(u-i))+a[j+1,i+1]*(u-i))*(v-j)
    height = grid.scene_z_to_bl(interp(grid.h_soil))
    x,y = xy.T
    patch = np.sin(1.9*x+.41*y)*np.sin(1.33*y+.2*x)+.48*np.sin(.5*y-1.1*x)
    keep = (height > grid.water_surface_z()+.06) & (interp(grid.road)<rng.uniform(.08,.48,count)) & (patch>-.83)
    n = keep.sum()*7
    def clump(a):
        return np.repeat(a[keep],7,axis=0)
    roots = clump(np.column_stack((xy,height)))
    roots[:,:2] += rng.normal(0,.038,(n,2))
    roots[:,2] -= .036
    h = clump(.185+.065*patch)*rng.uniform(.48,1.65,n)
    angle = rng.uniform(0,2*np.pi,n)
    side = np.column_stack((np.sin(angle),-np.cos(angle),np.zeros(n)))*rng.uniform(.003,.009,(n,1))
    bend = np.column_stack((np.cos(angle)+.52,np.sin(angle),np.zeros(n)))*h[:,None]*rng.uniform(.28,.85,(n,1))
    up = np.column_stack((np.zeros(n),np.zeros(n),h))
    mid = roots+up*.60+bend*.24
    pos=np.stack((roots-side,roots+side,mid-.66*side,mid+.66*side,roots+up+bend),axis=1)
    triangles = (np.arange(n)[:,None]*5+np.array([0,1,2,2,1,3,2,3,4])).astype('i4')
    uv=np.tile([[0,0],[1,0],[0,.6],[1,.6],[.5,1]],(n,1))
    colour = clump(np.where((patch>.8)[:,None],[.23,.166,.07],[.088,.108,.045])) * rng.uniform(.55,1.32,(n,1))
    return pos.reshape(-1,3),triangles,uv,np.repeat(colour,5,axis=0)
